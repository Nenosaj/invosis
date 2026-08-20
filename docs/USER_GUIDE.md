# Invosis — User Guide

Welcome to **Invosis**, your self-hosted invoice management app. This guide walks you through everything you need to know.

---

## Table of Contents

1. [First-Time Setup](#1-first-time-setup)
2. [Logging In](#2-logging-in)
3. [Settings](#3-settings)
4. [Managing Clients](#4-managing-clients)
5. [Creating an Invoice](#5-creating-an-invoice)
6. [Invoice Statuses](#6-invoice-statuses)
7. [PDF Export](#7-pdf-export)
8. [Email Reminders](#8-email-reminders)
9. [Backup & Restore](#9-backup--restore)
10. [Managing Users](#10-managing-users-admin-only)
11. [n8n Integration](#11-n8n-integration-optional)

---

## 1. First-Time Setup

When you first open Invosis, you'll be taken to the **Setup** screen. This only appears once.

1. Enter your **name**, **email address**, and a **password** (minimum 8 characters)
2. Click **Create Admin Account**
3. You'll be redirected to the dashboard — you're in!

> ℹ️ This creates the first administrator account. You can add more users later from the **Users** page.

---

## 2. Logging In

Navigate to your Invosis URL. Enter your email and password and click **Login**.

Your session lasts **7 days** — you won't need to log in again unless you log out or clear your browser cookies.

To **log out**, click the **Logout** button in the top-right corner of any page.

---

## 3. Settings

Go to **Settings** to configure Invosis before creating your first invoice.

> ⚠️ Settings is only accessible by **admin** users.

### Business Info
| Field | Description |
|---|---|
| **Business Name** | Printed top-right on every PDF invoice |
| **Business Country** | Printed below your name on PDFs |
| **Currency** | Shown on invoices (e.g. AUD, PHP, USD) |
| **Default Terms** | Pre-filled on every new invoice (e.g. payment details) |
| **Invoice Number Prefix** | Optional prefix added to invoice numbers (e.g. `INV-` → `INV-0000001`) |

### Email / SMTP
Set this up if you want Invosis to automatically email reminders to clients.

| Field | Description |
|---|---|
| **SMTP Host** | Your mail server (default: `smtp.gmail.com`) |
| **SMTP Port** | Usually `465` (SSL) or `587` (TLS) |
| **SMTP Username** | Your email address |
| **App Password** | For Gmail: generate an App Password at myaccount.google.com → Security |
| **Invoice Email Subject** | Template for the email subject line |
| **Reminder Cooldown (days)** | Minimum days between reminder emails per invoice |

Click **Send Test Email** to confirm your SMTP settings work.

### Reminders
| Field | Description |
|---|---|
| **Reminder Send Time** | What time the daily reminder sweep runs (e.g. `09:00`) |
| **Days Before Due** | How many days before the due date to start reminding |

### n8n Webhook
If you use n8n, paste your webhook URL here. Invosis will fire events to n8n on invoice actions.

---

## 4. Managing Clients

Go to **Clients** to manage the people/businesses you bill.

### Adding a Client
1. Click **+ Add Client**
2. Fill in: **Name** (required), **Email** (for reminders), **Address** (shown on PDFs)
3. Click **Save**

### Editing / Deleting
Click **Edit** or **Delete** next to any client. Deleting a client will also delete all their invoices.

---

## 5. Creating an Invoice

Go to **Invoices** → click **+ New Invoice**.

### Invoice Fields
| Field | Description |
|---|---|
| **Client** | Select from your client list |
| **Invoice Number** | Auto-generated (e.g. `0000001`). You can also type one manually |
| **Date of Issue** | When the invoice was issued (defaults to today) |
| **Due Date** | Payment due date (defaults to 14 days from today) |
| **Tax Rate (%)** | Applied to the subtotal (0 = no tax) |
| **Amount Paid** | If the client has already paid something, enter it here |
| **Terms** | Payment instructions (pre-filled from Settings) |
| **Notes** | Optional extra note on the PDF |

### Line Items
1. Click **+ Add Item** or click a **saved template chip** to pre-fill a row
2. Fill in: **Description**, optional **Sub-description** (shown in smaller gray text on PDF), **Rate**, **Qty**
3. The line total and grand totals calculate automatically
4. Click **×** to remove a row

### Saving Line Item Templates
Type an item, then save it as a template from the **Settings → Saved Line Item Templates** section. It'll appear as a quick-add chip on the invoice form.

### Saving
Click **Save Invoice** to create the invoice as a **draft**. You can edit it anytime until you mark it as sent.

---

## 6. Invoice Statuses

```
draft → sent → paid
              ↓
           overdue (auto, if past due date)
```

| Status | Meaning | What happens |
|---|---|---|
| **Draft** | Created but not sent | Editable, not tracked for reminders |
| **Sent** | Marked as sent to client | Triggers email + n8n webhook, starts reminder tracking |
| **Overdue** | Past due date, still unpaid | Auto-set by daily cron; reminder emails sent |
| **Paid** | Payment received | Triggers paid event, stops reminders |

### How to transition
- Open an invoice → use the **Mark as Sent** or **Mark as Paid** buttons

---

## 7. PDF Export

Every invoice has a **View PDF** button (visible after saving). Click it to open or download the A4 PDF in your browser.

The PDF includes:
- Your business name and country (top right)
- Client name and address, date of issue, due date, invoice number, amount due
- Line items table with descriptions and totals
- Subtotal, tax, total, amount paid, amount due
- Terms and notes

To customize the PDF layout, edit `src/services/pdf.js`.

---

## 8. Email Reminders

Invosis automatically emails clients for **overdue** and **due-soon** invoices.

### How it works
- A **daily cron job** runs at your configured `reminder_send_time` (default: 09:00)
- It checks for invoices in `sent` or `overdue` status where:
  - Due date is within `reminder_days_before_due` days (default: 3)
  - OR the invoice is already past due
  - AND it hasn't been reminded within the cooldown window
- It sends the reminder email and updates `last_reminder_sent_at`

### Manual trigger
Settings → scroll to bottom → click **Send Test Reminder Sweep Now** to fire immediately (useful for testing).

### Requirements
SMTP must be configured in Settings. Test it with **Send Test Email** first.

---

## 9. Backup & Restore

### Downloading a backup
Settings → **Backup & Export** section → click **⬇ Download Backup**

This downloads a JSON file (`invosis-backup-YYYY-MM-DD.json`) containing:
- All clients
- All invoices with line items
- All settings (SMTP password excluded for security)
- All line item templates

### What to do with the backup
- Save it to your computer or cloud storage
- It serves as a point-in-time snapshot of all your data

> ℹ️ The backup is JSON — it can be imported/restored by a developer if needed.

---

## 10. Managing Users (Admin Only)

Go to **Users** (visible in nav only for admins) to manage who can access Invosis.

### User Roles
| Role | What they can do |
|---|---|
| **Admin** | Everything — invoices, clients, settings, user management |
| **User** | Invoices, clients, line item templates, backup |

### Adding a User
1. Click **+ Add User**
2. Fill in name, email, password, and role
3. Click **Save**
4. Share the email + password with the new user — they can change their password after logging in

### Resetting a Password
Click **Reset Password** next to any user. Enter a new password for them.

### Changing Your Own Password
Users → scroll to **Change My Password** → enter current password + new password.

### Deleting a User
Click **Delete** next to any user. You cannot delete your own account.

---

## 11. n8n Integration (Optional)

Invosis fires webhook events to n8n when invoice actions occur.

### Setup
1. In n8n: create a workflow with a **Webhook** trigger node (POST), copy the Production URL
2. In Invosis: Settings → paste the URL into **n8n Webhook URL** → Save

### Events fired
| Event | Trigger |
|---|---|
| `invoice.created` | New invoice saved |
| `invoice.sent` | Marked as sent |
| `invoice.paid` | Marked as paid |
| `invoice.due_soon` | Daily cron: invoice due within X days |
| `invoice.overdue` | Daily cron: invoice past due date |

### Payload format
```json
{
  "event": "invoice.overdue",
  "sent_at": "2026-08-19T01:00:00.000Z",
  "data": {
    "id": 1,
    "invoice_number": "0000001",
    "status": "overdue",
    "amount_due": 500,
    "due_date": "2026-08-15",
    "client": { "name": "Alice", "email": "alice@example.com" },
    "items": [...]
  }
}
```

Use a **Switch** node in n8n to branch on `event` for different actions.
