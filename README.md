# Invoice App

A simple, self-hosted invoice maker for personal/freelance use. Node.js + Express + SQLite,
PDF invoices generated to match your template, and two ways to hook it up to n8n for due-date reminders.

No accounts, no cloud — everything lives in one SQLite file in a Docker volume.

## What's inside

- **Clients** — simple contact list you bill
- **Invoices** — line items, tax, part-payments, status (draft → sent → paid/overdue)
- **PDF export** — `GET /api/invoices/:id/pdf`, styled to match your reference invoice (business
  name top-right, Billed To / Date of Issue / Due Date / Invoice Number / Amount Due header row,
  line-item table with optional sub-description lines like "25% of $500.00", totals block, terms/payment info)
- **REST API** for everything (see below)
- **n8n integration**, both directions:
  1. The app **pushes a webhook** to n8n on `invoice.created`, `invoice.sent`, `invoice.paid`,
     `invoice.due_soon`, `invoice.overdue`
  2. n8n can **pull** `GET /api/reminders/due` any time on its own schedule
  3. A built-in daily cron inside the app also sweeps for due/overdue invoices and pushes webhooks automatically

## Running it (Docker, on WSL)

Prerequisites: Docker Desktop with WSL2 integration enabled, or Docker Engine installed directly inside your WSL distro.

```bash
cd invoice-app
docker compose up -d --build
```

This starts two containers on one Docker network:
- `invoice-app` → http://localhost:3000
- `n8n` → http://localhost:5678

Both persist data in named Docker volumes (`invoice-data`, `n8n-data`), so `docker compose down` (without `-v`) is safe.

Already run n8n separately? Delete/comment out the `n8n:` service block in `docker-compose.yml`
and just set your `n8n_webhook_url` in Settings to wherever your existing n8n instance is reachable from this container (e.g. `http://host.docker.internal:5678/webhook/...`).

### First-time setup

1. Open http://localhost:3000/settings.html
2. Fill in your business name/country (this prints top-right on every PDF) and default payment terms
3. Add a client at http://localhost:3000/clients.html
4. Create an invoice at http://localhost:3000/index.html

## Running it without Docker (dev)

```bash
npm install
npm start
# http://localhost:3000
```

Data is stored in `./data/invoices.db` by default.

## REST API reference

| Method | Path                         | Notes |
|--------|------------------------------|-------|
| GET    | `/api/clients`                | list |
| POST   | `/api/clients`                | `{ name, address, email }` |
| PUT    | `/api/clients/:id`             | |
| DELETE | `/api/clients/:id`             | |
| GET    | `/api/invoices?status=&overdue=true` | list, optional filters |
| GET    | `/api/invoices/:id`            | full invoice incl. items + client |
| POST   | `/api/invoices`                | see body shape below |
| PUT    | `/api/invoices/:id`             | partial update, any field optional |
| DELETE | `/api/invoices/:id`             | |
| POST   | `/api/invoices/:id/send`        | status → `sent`, fires `invoice.sent` webhook |
| POST   | `/api/invoices/:id/mark-paid`   | `{ amount_paid? }` defaults to full total, fires `invoice.paid` if fully paid |
| GET    | `/api/invoices/:id/pdf`         | streams the PDF |
| GET    | `/api/settings`                | key/value map |
| PUT    | `/api/settings`                | partial update |
| GET    | `/api/reminders/due?days=3`     | `{ overdue: [...], due_soon: [...] }` — **this is what n8n polls** |
| POST   | `/api/reminders/trigger`        | manually re-run the sweep + push webhooks now (handy for testing) |

Create-invoice body:
```json
{
  "client_id": 1,
  "date_of_issue": "2026-06-05",
  "due_date": "2026-06-19",
  "tax_rate": 0,
  "terms": "PAYMENT INFORMATION:\nBSB: 774-001\nAccount: 244493264",
  "items": [
    { "description": "Social Media Marketing", "sub_description": "25% of $500.00", "rate": 125, "qty": 1 },
    { "description": "Google Business Profile Optimisation", "sub_description": "25% of $100", "rate": 25, "qty": 1 }
  ]
}
```

## Wiring up n8n

### Option A — n8n pulls on a schedule (recommended starting point)

1. In n8n: **Schedule Trigger** node → run daily, e.g. 9:00 AM
2. **HTTP Request** node → `GET http://invoice-app:3000/api/reminders/due`
   (use `http://invoice-app:3000` if n8n is the container in the same compose file; otherwise use
   `http://localhost:3000` or your host's WSL IP)
3. The response is `{ overdue: [...], due_soon: [...] }` — each invoice includes `client.email`,
   `invoice_number`, `due_date`, `amount_due`, `total`.
4. **Split Out** (or **Item Lists**) node on `overdue` (and again on `due_soon`) to get one item per invoice
5. **Send Email** / **Slack** / **Telegram** node → build your reminder message from the fields above

### Option B — the app pushes events to n8n

1. In n8n: create a workflow starting with a **Webhook** node (POST), copy its Production URL
2. In the invoice app: Settings → paste that URL into **n8n Webhook URL** → Save
3. From then on, every relevant action POSTs a JSON body to that webhook:
   ```json
   {
     "event": "invoice.overdue",
     "sent_at": "2026-06-20T01:00:00.000Z",
     "data": { "id": 1, "invoice_number": "0000001", "status": "overdue", "amount_due": 150,
                "due_date": "2026-06-19", "client": { "name": "Clinton Barker", "email": "..." }, "items": [...] }
   }
   ```
4. In n8n, add a **Switch** node on `{{$json.event}}` to branch into different actions
   (`invoice.overdue` → reminder email, `invoice.paid` → thank-you message, etc.)
5. Use the **Send Test Reminder Sweep Now** button on the Settings page to fire this immediately without waiting for the daily cron

Both options can run at once — pulling gives n8n full control over timing, pushing gives you
real-time events. The app's own daily cron (time configurable in Settings) also runs the same sweep
automatically and pushes webhooks if a URL is configured, so Option B works even if you never touch n8n's scheduler.

## Customizing the PDF template

The PDF is drawn in `src/services/pdf.js` using [PDFKit](https://pdfkit.org/) — no headless
browser needed, so the Docker image stays small. It's laid out to mirror your reference invoice:
right-aligned business name/country header, a 4-column info row (Billed To / Date of Issue+Due Date /
Invoice Number / Amount Due), a line-item table with optional gray sub-description text, and a
right-aligned totals block. Edit the coordinates/fonts directly in that file if you want to tweak spacing,
add a logo (`doc.image(...)`), or change fonts.

## Notes

- Invoice numbers auto-increment as 7-digit zero-padded strings (`0000001`), optionally prefixed
  via Settings (e.g. `INV-0000001`)
- Marking an invoice paid (fully) automatically flips status to `paid`
- The daily cron also flips `sent` invoices past their due date to `overdue`
- This is intentionally single-user/local — there's no login. Don't expose port 3000 to the public internet as-is.
