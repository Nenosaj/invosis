const express = require('express');
const router = express.Router();
const db = require('../db');
const { getUserSettings } = require('../db');
const { sendTestEmail } = require('../services/email');

// GET /api/settings
router.get('/', (req, res) => {
  const settings = getUserSettings(req.session.userId);
  // Mask SMTP password
  if (settings.smtp_pass) settings.smtp_pass = '';
  res.json(settings);
});

// PUT /api/settings
router.put('/', (req, res) => {
  const updates = req.body;
  if (!updates || typeof updates !== 'object') {
    return res.status(400).json({ error: 'Invalid settings object' });
  }

  // Preserve existing password if not provided
  if (updates.smtp_pass === '') {
    delete updates.smtp_pass;
  }

  const stmt = db.prepare(`
    INSERT INTO user_settings (user_id, key, value)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
  `);

  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(updates)) {
      stmt.run(req.session.userId, k, String(v));
    }
  });
  tx();

  res.json({ success: true, settings: getUserSettings(req.session.userId) });
});

// POST /api/settings/test-email
router.post('/test-email', async (req, res) => {
  const { to } = req.body;
  if (!to) return res.status(400).json({ error: 'Recipient email (to) is required' });

  const settings = getUserSettings(req.session.userId);
  try {
    const info = await sendTestEmail(to, settings);
    res.json({ success: true, info });
  } catch (err) {
    console.error('[test-email] failed:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
