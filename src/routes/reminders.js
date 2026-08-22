const express = require('express');
const db = require('../db');
const { sendReminderEmail } = require('../services/email');
const { getUserSettings } = require('../db');

const router = express.Router();

function withClient(invoice, userId) {
  const client = db.prepare('SELECT id, name, email FROM clients WHERE id = ? AND user_id = ?').get(invoice.client_id, userId);
  return { ...invoice, client };
}

// GET /api/reminders/due
router.get('/due', (req, res) => {
  const userId = req.session.userId;
  const settings = getUserSettings(userId);
  const days = req.query.days ? Number(req.query.days) : Number(settings.reminder_days_before_due || 3);

  const overdue = db
    .prepare("SELECT * FROM invoices WHERE user_id = ? AND status IN ('sent','overdue') AND due_date < date('now') ORDER BY due_date ASC")
    .all(userId)
    .map(inv => withClient(inv, userId));

  const dueSoon = db
    .prepare(`
      SELECT * FROM invoices
      WHERE user_id = ?
        AND status = 'sent'
        AND due_date >= date('now')
        AND due_date <= date('now', '+' || ? || ' days')
      ORDER BY due_date ASC
    `)
    .all(userId, days)
    .map(inv => withClient(inv, userId));

  res.json({ overdue, due_soon: dueSoon, checked_at: new Date().toISOString() });
});

// POST /api/reminders/trigger — manual sweep for current user
router.post('/trigger', async (req, res) => {
  const userId = req.session.userId;
  const results = await runReminderSweepForUser(userId);
  res.json(results);
});

async function runReminderSweepForUser(userId) {
  const settings = getUserSettings(userId);
  const days = Number(settings.reminder_days_before_due || 3);
  const cooldownDays = Number(settings.email_reminder_cooldown_days || 3);

  const cooldownExpr = `(last_reminder_sent_at IS NULL OR last_reminder_sent_at <= datetime('now', '-${cooldownDays} days'))`;

  const overdue = db
    .prepare(`SELECT * FROM invoices WHERE user_id = ? AND status IN ('sent','overdue') AND due_date < date('now') AND ${cooldownExpr}`)
    .all(userId)
    .map(inv => withClient(inv, userId));

  const dueSoon = db
    .prepare(`
      SELECT * FROM invoices
      WHERE user_id = ?
        AND status = 'sent'
        AND due_date >= date('now')
        AND due_date <= date('now', '+' || ? || ' days')
        AND ${cooldownExpr}
    `)
    .all(userId, days)
    .map(inv => withClient(inv, userId));

  const sent = [];

  for (const invoice of overdue) {
    const emailResult = await sendReminderEmail(invoice, settings, 'overdue');
    db.prepare("UPDATE invoices SET status = 'overdue', last_reminder_sent_at = datetime('now') WHERE id = ? AND user_id = ?").run(invoice.id, userId);
    sent.push({ invoice_number: invoice.invoice_number, event: 'overdue', email: emailResult });
  }

  for (const invoice of dueSoon) {
    const emailResult = await sendReminderEmail(invoice, settings, 'due_soon');
    db.prepare("UPDATE invoices SET last_reminder_sent_at = datetime('now') WHERE id = ? AND user_id = ?").run(invoice.id, userId);
    sent.push({ invoice_number: invoice.invoice_number, event: 'due_soon', email: emailResult });
  }

  return {
    checked_at: new Date().toISOString(),
    overdue_count: overdue.length,
    due_soon_count: dueSoon.length,
    sent,
  };
}

async function runReminderSweepAllUsers() {
  const users = db.prepare("SELECT id FROM users WHERE role = 'user'").all();
  let totalOverdue = 0;
  let totalDueSoon = 0;
  const allSent = [];

  for (const user of users) {
    const result = await runReminderSweepForUser(user.id);
    totalOverdue += result.overdue_count;
    totalDueSoon += result.due_soon_count;
    allSent.push(...result.sent);
  }

  return {
    checked_at: new Date().toISOString(),
    overdue_count: totalOverdue,
    due_soon_count: totalDueSoon,
    sent: allSent,
  };
}

module.exports = router;
module.exports.runReminderSweepForUser = runReminderSweepForUser;
module.exports.runReminderSweep = runReminderSweepAllUsers;
