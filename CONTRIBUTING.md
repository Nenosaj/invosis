# Contributing to Invosis

Thank you for contributing to **Invosis** — the self-hosted invoice app!

---

## Branch Strategy

| Branch    | Purpose                                                   |
|-----------|-----------------------------------------------------------|
| `main`    | **Production** — stable, deployed to Arch Linux server    |
| `develop` | **Active development** — all new work goes here           |

- `main` is always in a deployable state and is auto-served by Docker on the Arch Linux server.
- `develop` is the integration branch where features are tested before release.

---

## How to Make Changes

1. **Always branch off `develop`:**
   ```bash
   git checkout develop
   git pull origin develop
   git checkout -b feature/your-feature-name
   ```

2. **Make your changes**, commit with descriptive messages following
   [Conventional Commits](https://www.conventionalcommits.org/):
   ```
   feat: add PDF export for invoices
   fix: correct tax rounding on line items
   docs: update README with new env vars
   ```

3. **Open a Pull Request** targeting `develop` (not `main`).

4. **Releases:** When `develop` is stable and ready, it is merged into `main`.
   The server picks up the change automatically via Docker.

---

## Local Development Setup

### Prerequisites
- Node.js >= 18
- npm

### Install & Run

```bash
npm install
npm start
```

- App runs at **http://localhost:3000**
- Invoice data is stored in **`./data/invoices.db`** (SQLite)

---

## Docker Development

```bash
docker compose up -d --build
```

This builds the image and starts the app in the background. Useful for
testing production-like behaviour locally.

---

## Deployment

Deployment is fully automated:

- The **Arch Linux server** runs Docker and serves the app from the `main` branch.
- Production URL: **https://archlinux.tailea85ae.ts.net**
- Any merge to `main` triggers a redeploy (pull latest + restart container).

> Do **not** push directly to `main`. Always go through a PR from `develop`.

---

## Code Style

- Keep things simple and readable.
- Add comments where intent is non-obvious.
- Test your changes locally before opening a PR.
