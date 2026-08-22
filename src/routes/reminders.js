const express = require('express');
const db = require('../db');
const { sendReminderEmail, sendInvoiceEmail } = require('../services/email');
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
  const sent = [];

  // 1. Auto-send drafts whose Date of Issue is today or earlier
  const autoSendEnabled = settings.auto_send_on_issue_date !== 'false';
  let autoSentCount = 0;

  if (autoSendEnabled && settings.smtp_user && settings.smtp_pass) {
    const readyDrafts = db
      .prepare("SELECT * FROM invoices WHERE user_id = ? AND status = 'draft' AND date_of_issue <= date('now')")
      .all(userId)
      .map(inv => {
        const full = withClient(inv, userId);
        const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC').all(inv.id);
        return { ...full, items };
      });

    for (const draft of readyDrafts) {
      if (draft.client && draft.client.email) {
        try {
          const emailResult = await sendInvoiceEmail(draft, settings);
          db.prepare("UPDATE invoices SET status = 'sent', last_reminder_sent_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(draft.id, userId);
          sent.push({ invoice_number: draft.invoice_number, event: 'auto_dispatched', email: emailResult });
          autoSentCount++;
        } catch (err) {
          console.error(`[sweep] Failed to auto-send draft invoice ${draft.invoice_number}:`, err.message);
        }
      }
    }
  }

  // 2. Overdue & Due-Soon Reminders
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

  for (const invoice of overdue) {
    try {
      const emailResult = await sendReminderEmail(invoice, settings, 'overdue');
      db.prepare("UPDATE invoices SET status = 'overdue', last_reminder_sent_at = datetime('now') WHERE id = ? AND user_id = ?").run(invoice.id, userId);
      sent.push({ invoice_number: invoice.invoice_number, event: 'overdue', email: emailResult });
    } catch (err) {
      console.error(`[sweep] Failed to send overdue reminder for ${invoice.invoice_number}:`, err.message);
    }
  }

  for (const invoice of dueSoon) {
    try {
      const emailResult = await sendReminderEmail(invoice, settings, 'due_soon');
      db.prepare("UPDATE invoices SET last_reminder_sent_at = datetime('now') WHERE id = ? AND user_id = ?").run(invoice.id, userId);
      sent.push({ invoice_number: invoice.invoice_number, event: 'due_soon', email: emailResult });
    } catch (err) {
      console.error(`[sweep] Failed to send due-soon reminder for ${invoice.invoice_number}:`, err.message);
    }
  }

  return {
    checked_at: new Date().toISOString(),
    auto_sent_count: autoSentCount,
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
