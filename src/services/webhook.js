const db = require('../db');

function getWebhookUrl() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'n8n_webhook_url'").get();
  return row && row.value ? row.value.trim() : '';
}

/**
 * Pushes an event to the configured n8n webhook.
 * event: 'invoice.created' | 'invoice.sent' | 'invoice.paid' | 'invoice.due_soon' | 'invoice.overdue'
 * payload: plain object describing the invoice
 */
async function sendWebhook(event, payload) {
  const url = getWebhookUrl();
  if (!url) return { skipped: true, reason: 'no n8n_webhook_url configured' };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, sent_at: new Date().toISOString(), data: payload })
    });
    return { skipped: false, ok: res.ok, status: res.status };
  } catch (err) {
    console.error(`[webhook] failed to send "${event}":`, err.message);
    return { skipped: false, ok: false, error: err.message };
  }
}

module.exports = { sendWebhook, getWebhookUrl };
