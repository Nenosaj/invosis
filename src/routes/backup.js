const express = require('express');
const router = express.Router();
const db = require('../db');
const { getUserSettings } = require('../db');

// GET /api/backup — returns full JSON snapshot for the current logged-in user
router.get('/', (req, res) => {
  const userId = req.session.userId;
  try {
    const clients = db.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY id ASC').all(userId);
    const invoices = db.prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY id ASC').all(userId);

    const invoicesWithItems = invoices.map(inv => {
      const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC').all(inv.id);
      return { ...inv, items };
    });

    const settings = getUserSettings(userId);
    const safeSettings = { ...settings };
    delete safeSettings.smtp_pass;

    const lineItemTemplates = db.prepare('SELECT * FROM line_item_templates WHERE user_id = ? ORDER BY id ASC').all(userId);

    const backup = {
      version: '1.0.0',
      exported_at: new Date().toISOString(),
      user_id: userId,
      data: {
        settings: safeSettings,
        clients,
        invoices: invoicesWithItems,
        line_item_templates: lineItemTemplates
      }
    };

    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="invosis-backup-${date}.json"`);
    res.json(backup);
  } catch (err) {
    console.error('[backup] export failed:', err);
    res.status(500).json({ error: 'Failed to generate backup: ' + err.message });
  }
});

module.exports = router;
