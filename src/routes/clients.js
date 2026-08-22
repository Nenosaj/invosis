const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/clients
router.get('/', (req, res) => {
  const clients = db.prepare('SELECT * FROM clients WHERE user_id = ? ORDER BY name ASC').all(req.session.userId);
  res.json(clients);
});

router.get('/:id', (req, res) => {
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!client) return res.status(404).json({ error: 'Client not found' });
  res.json(client);
});

router.post('/', (req, res) => {
  const { name, address, email } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Name is required' });

  const info = db
    .prepare('INSERT INTO clients (user_id, name, address, email) VALUES (?, ?, ?, ?)')
    .run(req.session.userId, name, address || '', email || '');
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(client);
});

router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!existing) return res.status(404).json({ error: 'Client not found' });

  const { name, address, email } = req.body || {};
  const finalName = name || existing.name;
  const finalAddress = address != null ? address : existing.address;
  const finalEmail = email != null ? email : existing.email;

  db.prepare('UPDATE clients SET name = ?, address = ?, email = ? WHERE id = ?')
    .run(finalName, finalAddress, finalEmail, req.params.id);

  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id);
  res.json(client);
});

router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(req.params.id, req.session.userId);
  if (!existing) return res.status(404).json({ error: 'Client not found' });

  db.prepare('DELETE FROM clients WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

module.exports = router;
