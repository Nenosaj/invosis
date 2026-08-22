const express = require('express');
const db = require('../db');

const router = express.Router();

router.get('/', (req, res) => {
  const userId = req.session.userId;
  const clients = db.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name ASC').all(userId);
  res.json(clients);
});

router.get('/:id', (req, res) => {
  const userId = req.session.userId;
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!client) return res.status(404).json({ error: 'Contact not found' });
  res.json(client);
});

router.post('/', (req, res) => {
  const userId = req.session.userId;
  const { name, address, email } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: 'name is required' });
  const info = db
    .prepare('INSERT INTO clients (user_id, name, address, email) VALUES (?, ?, ?, ?)')
    .run(userId, name.trim(), (address || '').trim(), (email || '').trim());
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(info.lastInsertRowid, userId);
  res.status(201).json(client);
});

router.put('/:id', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Contact not found' });
  const { name, address, email } = req.body || {};
  db.prepare('UPDATE clients SET name = ?, address = ?, email = ? WHERE id = ? AND user_id = ?').run(
    name != null ? name.trim() : existing.name,
    address != null ? address.trim() : existing.address,
    email != null ? email.trim() : existing.email,
    req.params.id,
    userId
  );
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  res.json(client);
});

router.delete('/:id', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Contact not found' });
  db.prepare('DELETE FROM clients WHERE id = ? AND user_id = ?').run(req.params.id, userId);
  res.status(204).end();
});

module.exports = router;
