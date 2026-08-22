const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/line-items — list all saved templates for current user
router.get('/', (req, res) => {
  const userId = req.session.userId;
  const rows = db.prepare('SELECT * FROM line_item_templates WHERE user_id = ? ORDER BY name ASC').all(userId);
  res.json(rows);
});

// POST /api/line-items — create a template for current user
router.post('/', (req, res) => {
  const userId = req.session.userId;
  const { name, description, sub_description, rate } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'name is required' });
  try {
    const info = db.prepare(
      'INSERT INTO line_item_templates (user_id, name, description, sub_description, rate) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, name.trim(), (description || '').trim(), (sub_description || '').trim(), Number(rate) || 0);
    const row = db.prepare('SELECT * FROM line_item_templates WHERE id = ? AND user_id = ?').get(info.lastInsertRowid, userId);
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
  const userId = req.session.userId;
  const existing = db.prepare('SELECT id FROM line_item_templates WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Template not found' });
  db.prepare('DELETE FROM line_item_templates WHERE id = ? AND user_id = ?').run(req.params.id, userId);
  res.status(204).end();
});

module.exports = router;
