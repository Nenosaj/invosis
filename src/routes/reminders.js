const express = require('express');
const db = require('../db');
const { sendReminderEmail } = require('../services/email');

const router = express.Router();

function withClient(invoice) {
  const client = db.prepare('SELECT id, name, email FROM clients WHERE id = ?').get(invoice.client_id);
  return { ...invoice, client };
}

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  return s;
}

// GET /api/reminders/due
router.get('/due', (req, res) => {
  const daysRow = db.prepare("SELECT value FROM settings WHERE key = 'reminder_days_before_due'").get();
  const days = req.query.days ? Number(req.query.days) : Number((daysRow && daysRow.value) || 3);

  const overdue = db
    .prepare("SELECT * FROM invoices WHERE status IN ('sent','overdue') AND due_date < date('now') ORDER BY due_date ASC")
    .all()
    .map(withClient);

  const dueSoon = db
    .prepare(`
      SELECT * FROM invoices
      WHERE status = 'sent'
        AND due_date >= date('now')
        AND due_date <= date('now', '+' || ? || ' days')
      ORDER BY due_date ASC
    `)
    .all(days)
    .map(withClient);

  res.json({ overdue, due_soon: dueSoon, checked_at: new Date().toISOString() });
});

// POST /api/reminders/trigger — manual sweep
router.post('/trigger', async (req, res) => {
  const results = await runReminderSweep();
  res.json(results);
});

async function runReminderSweep() {
  const settings = getSettings();
  const days = Number(settings.reminder_days_before_due || 3);
  const cooldownDays = Number(settings.email_reminder_cooldown_days || 3);

  // Only remind if not reminded within cooldown window
  const cooldownExpr = `(last_reminder_sent_at IS NULL OR last_reminder_sent_at <= datetime('now', '-${cooldownDays} days'))`;

  const overdue = db
    .prepare(`SELECT * FROM invoices WHERE status IN ('sent','overdue') AND due_date < date('now') AND ${cooldownExpr}`)
    .all()
    .map(withClient);

  const dueSoon = db
    .prepare(`
      SELECT * FROM invoices
      WHERE status = 'sent'
        AND due_date >= date('now')
        AND due_date <= date('now', '+' || ? || ' days')
        AND ${cooldownExpr}
    `)
    .all(days)
    .map(withClient);

  const sent = [];

  for (const invoice of overdue) {
    const emailResult = await sendReminderEmail(invoice, settings, 'overdue');
    db.prepare("UPDATE invoices SET status = 'overdue', last_reminder_sent_at = datetime('now') WHERE id = ?").run(invoice.id);
    sent.push({ invoice_number: invoice.invoice_number, event: 'overdue', email: emailResult });
  }

  for (const invoice of dueSoon) {
    const emailResult = await sendReminderEmail(invoice, settings, 'due_soon');
    db.prepare("UPDATE invoices SET last_reminder_sent_at = datetime('now') WHERE id = ?").run(invoice.id);
    sent.push({ invoice_number: invoice.invoice_number, event: 'due_soon', email: emailResult });
  }

  return {
    checked_at: new Date().toISOString(),
    overdue_count: overdue.length,
    due_soon_count: dueSoon.length,
    sent,
  };
}

module.exports = router;
module.exports.runReminderSweep = runReminderSweep;
