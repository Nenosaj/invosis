const express = require('express');
const router = express.Router();
const db = require('../db');
const { sendReminderEmail } = require('../services/email');
const { getUserSettings } = require('../db');

function withClient(inv) {
  const client = db.prepare('SELECT id, name, email FROM clients WHERE id = ?').get(inv.client_id);
  return { ...inv, client };
}

// GET /api/reminders/due
router.get('/due', (req, res) => {
  const userId = req.session.userId;
  const settings = getUserSettings(userId);
  const days = Number(settings.reminder_days_before_due || 3);

  const overdue = db
    .prepare("SELECT * FROM invoices WHERE user_id = ? AND status IN ('sent','overdue') AND due_date < date('now') ORDER BY due_date ASC")
    .all(userId)
    .map(withClient);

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
    .map(withClient);

  res.json({ overdue, due_soon: dueSoon, checked_at: new Date().toISOString() });
});

// POST /api/reminders/trigger — manual sweep
router.post('/trigger', async (req, res) => {
  const results = await runReminderSweep();
  res.json(results);
});

async function runReminderSweep() {
  const users = db.prepare("SELECT id FROM users WHERE role = 'user'").all();
  const allSent = [];
  let totalOverdue = 0;
  let totalDueSoon = 0;

  for (const user of users) {
    const settings = getUserSettings(user.id);
    const days = Number(settings.reminder_days_before_due || 3);
    const cooldownDays = Number(settings.email_reminder_cooldown_days || 3);

    const cooldownExpr = `(last_reminder_sent_at IS NULL OR last_reminder_sent_at <= datetime('now', '-${cooldownDays} days'))`;

    const overdue = db
      .prepare(`SELECT * FROM invoices WHERE user_id = ? AND status IN ('sent','overdue') AND due_date < date('now') AND ${cooldownExpr}`)
      .all(user.id)
      .map(withClient);

    const dueSoon = db
      .prepare(`
        SELECT * FROM invoices
        WHERE user_id = ?
          AND status = 'sent'
          AND due_date >= date('now')
          AND due_date <= date('now', '+' || ? || ' days')
          AND ${cooldownExpr}
      `)
      .all(user.id, days)
      .map(withClient);
      
    totalOverdue += overdue.length;
    totalDueSoon += dueSoon.length;

    for (const invoice of overdue) {
      try {
        const emailResult = await sendReminderEmail(invoice, settings, 'overdue');
        db.prepare("UPDATE invoices SET status = 'overdue', last_reminder_sent_at = datetime('now') WHERE id = ?").run(invoice.id);
        allSent.push({ invoice_number: invoice.invoice_number, event: 'overdue', email: emailResult });
      } catch (err) {
        console.error(`[reminders] Error sending overdue reminder for invoice ${invoice.id}:`, err);
      }
    }

    for (const invoice of dueSoon) {
      try {
        const emailResult = await sendReminderEmail(invoice, settings, 'due_soon');
        db.prepare("UPDATE invoices SET last_reminder_sent_at = datetime('now') WHERE id = ?").run(invoice.id);
        allSent.push({ invoice_number: invoice.invoice_number, event: 'due_soon', email: emailResult });
      } catch (err) {
        console.error(`[reminders] Error sending due_soon reminder for invoice ${invoice.id}:`, err);
      }
    }
  }

  return {
    checked_at: new Date().toISOString(),
    overdue_count: totalOverdue,
    due_soon_count: totalDueSoon,
    sent: allSent,
  };
}

module.exports = router;
module.exports.runReminderSweep = runReminderSweep;
