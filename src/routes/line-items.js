const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/line-items — list all saved templates
router.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM line_item_templates ORDER BY name ASC').all();
  res.json(rows);
});

// POST /api/line-items — create a template
router.post('/', (req, res) => {
  const { name, description, rate } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'name is required' });
  try {
    const info = db.prepare(
      'INSERT INTO line_item_templates (name, description, rate) VALUES (?, ?, ?)'
    ).run(name.trim(), (description || '').trim(), Number(rate) || 0);
    const row = db.prepare('SELECT * FROM line_item_templates WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(row);
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'A template with that name already exists' });
    }
    throw err;
  }
});

// DELETE /api/line-items/:id
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT id FROM line_item_templates WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Template not found' });
  db.prepare('DELETE FROM line_item_templates WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

module.exports = router;
