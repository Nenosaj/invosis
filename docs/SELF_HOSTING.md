# Invosis — Self-Hosting Guide

This guide covers deploying and maintaining Invosis on your own server.

---

## Requirements

- Docker + Docker Compose (or Docker Compose plugin)
- Any Linux machine (tested on Arch Linux)
- Optional: Tailscale for remote access

---

## Quick Start (Docker)

```bash
git clone https://github.com/Nenosaj/invosis.git invoice-app
cd invoice-app
docker compose up -d --build
```

The app will be available at **http://localhost:3000**.

Open it in your browser — you'll be greeted by the **first-run setup** screen to create your admin account.

---

## Environment Variables

Set these in `docker-compose.yml` under the `environment:` key, or in a `.env` file for local dev.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port the app listens on |
| `DATA_DIR` | `/app/data` | Directory for SQLite database and sessions |
| `SESSION_SECRET` | `invosis-secret-change-me-in-production` | Secret key for signing session cookies |

> ⚠️ **Always set a strong `SESSION_SECRET` in production.** Generate one with:
> ```bash
> node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
> ```

### Example docker-compose.yml environment section
```yaml
environment:
  - PORT=3000
  - DATA_DIR=/app/data
  - SESSION_SECRET=your-random-secret-here
```

---

## Data Persistence

All data lives in a single SQLite file. In Docker, it's stored in a named volume:

```yaml
volumes:
  - invosis-data:/app/data
```

This means:
- `docker compose down` — data is safe ✅
- `docker compose down -v` — **deletes all data** ⚠️
- Container rebuild — data is safe ✅

---

## Updating the App

```bash
cd ~/invoice-app
git pull
docker compose up -d --build
```

The new image will be built and the container restarted. Your data volume is untouched.

---

## Backups

### Manual (from the app)
Settings → **Backup & Export** → **Download Backup**

Downloads a full JSON snapshot to your device.

### Automated (server-side cron)
Add to your server's crontab (`crontab -e`):

```bash
# Every Sunday at 2AM — copy SQLite DB out of the Docker volume
0 2 * * 0 docker cp invosis:/app/data/invoices.db ~/backups/invoices-$(date +\%Y\%m\%d).db
```

Create the backup directory first:
```bash
mkdir -p ~/backups
```

---

## Exposing to the Internet

### Option A — Tailscale Funnel (Recommended)
Gives you a public HTTPS URL with a free SSL cert, routed through Tailscale:

```bash
# One-time: enable Funnel on your tailnet at https://login.tailscale.com/f/funnel
sudo tailscale funnel --bg 80
```

Your app will be available at `https://<machine-name>.ts.net`.

### Option B — Nginx + Certbot
Set up Nginx as a reverse proxy and obtain a Let's Encrypt certificate.

### Option C — Tailscale (private only)
Only accessible to devices on your Tailscale network — no public exposure at all.

---

## Running Without Docker (Dev)

```bash
npm install
npm start
# OR for auto-reload on file changes:
npm run dev
```

Data is stored in `./data/invoices.db` by default.

---

## Firewall Notes

If using UFW, allow the port:

```bash
sudo ufw allow 3000    # if accessing directly
sudo ufw allow 80      # if using Nginx
sudo ufw allow 443     # if using HTTPS
```

---

## Troubleshooting

### App not starting
```bash
docker compose logs invosis
```

### Can't access from another device
- Check UFW: `sudo ufw status`
- Check Docker port binding: `docker ps` — should show `0.0.0.0:3000->3000/tcp`

### Forgot admin password
```bash
# Get a shell in the container
docker exec -it invosis sh

# Reset password via Node
node -e "
const db = require('./src/db');
const bcrypt = require('bcrypt');
const hash = bcrypt.hashSync('newpassword123', 12);
db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(hash, 'your@email.com');
console.log('Password reset');
"
```

### Database locked
The app uses WAL mode which prevents most locking issues. If you see a locked error, restart the container:
```bash
docker compose restart invosis
```
