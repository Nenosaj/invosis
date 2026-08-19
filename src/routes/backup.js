const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/backup — exports all data as a downloadable JSON file
router.get('/', (req, res) => {
  try {
    const clients = db.prepare('SELECT * FROM clients ORDER BY id ASC').all();

    const invoices = db.prepare('SELECT * FROM invoices ORDER BY id ASC').all().map(inv => {
      const items = db.prepare(
        'SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC'
      ).all(inv.id);
      const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(inv.client_id);
      return { ...inv, items, client };
    });

    const settings = (() => {
      const rows = db.prepare('SELECT key, value FROM settings').all();
      const s = {};
      for (const r of rows) s[r.key] = r.value;
      // Mask SMTP password
      if (s.smtp_pass) s.smtp_pass = '';
      return s;
    })();

    const lineItemTemplates = db.prepare(
      'SELECT * FROM line_item_templates ORDER BY name ASC'
    ).all();

    const backup = {
      exported_at: new Date().toISOString(),
      version: 1,
      data: { settings, clients, invoices, line_item_templates: lineItemTemplates }
    };

    const filename = `invosis-backup-${new Date().toISOString().slice(0, 10)}.json`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/json');
    res.json(backup);
  } catch (err) {
    console.error('[backup] export failed:', err.message);
    res.status(500).json({ error: 'Backup failed' });
  }
});

module.exports = router;
