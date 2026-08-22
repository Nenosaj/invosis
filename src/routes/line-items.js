const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/line-items
router.get('/', (req, res) => {
  const templates = db.prepare('SELECT * FROM line_item_templates WHERE user_id = ? ORDER BY name ASC').all(req.session.userId);
  res.json(templates);
});

router.post('/', (req, res) => {
  const { name, description, rate } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Name is required' });

  try {
    const info = db
      .prepare('INSERT INTO line_item_templates (user_id, name, description, rate) VALUES (?, ?, ?, ?)')
      .run(req.session.userId, name, description || '', Number(rate) || 0);
    const template = db.prepare('SELECT * FROM line_item_templates WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(template);
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Template with this name already exists' });
    }
    res.status(500).json({ error: 'Database error' });
  }
});

router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM line_item_templates WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!existing) return res.status(404).json({ error: 'Template not found' });

  const { name, description, rate } = req.body || {};
  const finalName = name || existing.name;
  const finalDesc = description != null ? description : existing.description;
  const finalRate = rate != null ? Number(rate) : existing.rate;

  try {
    db.prepare('UPDATE line_item_templates SET name = ?, description = ?, rate = ? WHERE id = ? AND user_id = ?')
      .run(finalName, finalDesc, finalRate, req.params.id, req.session.userId);
    const template = db.prepare('SELECT * FROM line_item_templates WHERE id = ?').get(req.params.id);
    res.json(template);
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Template with this name already exists' });
    }
    res.status(500).json({ error: 'Database error' });
  }
});

router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM line_item_templates WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!existing) return res.status(404).json({ error: 'Template not found' });

  db.prepare('DELETE FROM line_item_templates WHERE id = ? AND user_id = ?').run(req.params.id, req.session.userId);
  res.status(204).end();
});

module.exports = router;
