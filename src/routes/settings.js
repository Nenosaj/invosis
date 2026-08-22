const express = require('express');
const db = require('../db');
const { getUserSettings } = require('../db');
const nodemailer = require('nodemailer');

const router = express.Router();

router.get('/', (req, res) => {
  const userId = req.session.userId;
  const settings = getUserSettings(userId);
  if (settings.smtp_pass) settings.smtp_pass = '••••••••';
  res.json(settings);
});

router.put('/', (req, res) => {
  const userId = req.session.userId;
  const updates = req.body || {};
  const stmt = db.prepare(
    'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value'
  );
  const tx = db.transaction((entries) => {
    for (const [k, v] of entries) {
      if (k === 'smtp_pass' && String(v).includes('•')) continue;
      stmt.run(userId, k, String(v ?? ''));
    }
  });
  tx(Object.entries(updates));
  const settings = getUserSettings(userId);
  if (settings.smtp_pass) settings.smtp_pass = '••••••••';
  res.json(settings);
});

// POST /api/settings/test-email — sends a test email to the configured smtp_user address
router.post('/test-email', async (req, res) => {
  const userId = req.session.userId;
  const settings = getUserSettings(userId);
  if (!settings.smtp_user || !settings.smtp_pass) {
    return res.json({ sent: false, reason: 'SMTP username and password are not configured' });
  }

  const transporter = nodemailer.createTransport({
    host: settings.smtp_host || 'smtp.gmail.com',
    port: Number(settings.smtp_port) || 465,
    secure: (Number(settings.smtp_port) || 465) === 465,
    auth: { user: settings.smtp_user, pass: settings.smtp_pass },
  });

  try {
    const info = await transporter.sendMail({
      from: `"${settings.business_name || 'Invosis'}" <${settings.smtp_user}>`,
      to: settings.smtp_user,
      subject: 'Invosis — Email test successful!',
      html: `
        <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px;">
          <h2 style="color:#4f46e5;margin-bottom:8px;">&#10003; Email is working!</h2>
          <p style="color:#4b5563;">Your Invosis email settings are correctly configured.</p>
          <p style="color:#4b5563;">Contacts will now receive emails when you:</p>
          <ul style="color:#4b5563;">
            <li>Mark an invoice as <strong>Sent</strong></li>
            <li>Have overdue or due-soon invoices (daily at ${settings.reminder_send_time || '09:00'})</li>
          </ul>
          <p style="color:#9ca3af;font-size:12px;margin-top:24px;">— Invosis</p>
        </div>
      `,
    });
    console.log(`[email] Test email sent — ${info.messageId}`);
    res.json({ sent: true, messageId: info.messageId });
  } catch (err) {
    console.error('[email] Test email failed:', err.message);
    res.json({ sent: false, error: err.message });
  }
});

module.exports = router;
