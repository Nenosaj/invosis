const express = require('express');
const router = express.Router();
const db = require('../db');
const { generateInvoicePdf } = require('../services/pdf');
const { sendInvoiceEmail } = require('../services/email');
const { getUserSettings } = require('../db');

function nextInvoiceNumber(userId) {
  const count = db.prepare('SELECT COUNT(*) as c FROM invoices WHERE user_id = ?').get(userId).c;
  const settings = getUserSettings(userId);
  const prefix = settings.invoice_number_prefix || '';
  return `${prefix}${(count + 1).toString().padStart(4, '0')}`;
}

function getFullInvoice(id, userId) {
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(id, userId);
  if (!invoice) return null;
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC').all(id);
  const client = db.prepare('SELECT id, name, email, address FROM clients WHERE id = ? AND user_id = ?').get(invoice.client_id, userId);
  return { ...invoice, items, client };
}

function computeTotals(items, taxRate, amountPaid) {
  const subtotal = items.reduce((s, it) => s + (it.line_total ?? (it.rate * it.qty)), 0);
  const tax = subtotal * (Number(taxRate || 0) / 100);
  const total = subtotal + tax;
  const amount_due = Math.max(0, total - Number(amountPaid || 0));
  return { subtotal, tax, total, amount_due };
}

// GET /api/invoices?status=sent&overdue=true
router.get('/', (req, res) => {
  const userId = req.session.userId;
  const { status, overdue } = req.query;
  let query = 'SELECT * FROM invoices WHERE user_id = ?';
  const params = [userId];

  if (status) {
    query += ' AND status = ?';
    params.push(status);
  }
  if (overdue === 'true') {
    query += " AND status = 'sent' AND due_date < date('now')";
  }
  query += ' ORDER BY date_of_issue DESC, id DESC';

  const invoices = db.prepare(query).all(...params);
  const withClients = invoices.map((inv) => {
    const client = db.prepare('SELECT id, name, email FROM clients WHERE id = ? AND user_id = ?').get(inv.client_id, userId);
    return { ...inv, client };
  });
  res.json(withClients);
});

router.get('/:id', (req, res) => {
  const userId = req.session.userId;
  const invoice = getFullInvoice(req.params.id, userId);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
  res.json(invoice);
});

// POST /api/invoices
router.post('/', (req, res) => {
  const userId = req.session.userId;
  const { client_id, invoice_number: reqInvoiceNumber, date_of_issue, due_date, tax_rate = 0, terms, notes, items } = req.body || {};

  if (!client_id || !date_of_issue || !due_date || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'client_id, date_of_issue, due_date, and at least one item are required' });
  }
  const client = db.prepare('SELECT * FROM clients WHERE id = ? AND user_id = ?').get(client_id, userId);
  if (!client) return res.status(400).json({ error: 'Contact does not exist' });

  const normalizedItems = items.map((it, idx) => ({
    description: it.description || '',
    sub_description: it.sub_description || '',
    qty: Number(it.qty) || 1,
    rate: Number(it.rate) || 0,
    line_total: it.line_total != null ? Number(it.line_total) : (Number(it.rate) || 0) * (Number(it.qty) || 1),
    sort_order: idx
  }));

  const { subtotal, tax, total, amount_due } = computeTotals(normalizedItems, tax_rate, 0);
  const invoice_number = (reqInvoiceNumber && reqInvoiceNumber.trim()) || nextInvoiceNumber(userId);
  const userSettings = getUserSettings(userId);
  const currency = userSettings.currency || 'AUD';

  const insertInvoice = db.prepare(`
    INSERT INTO invoices
      (user_id, invoice_number, client_id, date_of_issue, due_date, status, currency, subtotal, tax, total, amount_paid, amount_due, terms, notes)
    VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, 0, ?, ?, ?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO invoice_items (invoice_id, description, sub_description, rate, qty, line_total, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    const info = insertInvoice.run(
      userId,
      invoice_number,
      client_id,
      date_of_issue,
      due_date,
      currency,
      subtotal,
      tax,
      total,
      amount_due,
      terms || '',
      notes || ''
    );
    for (const it of normalizedItems) {
      insertItem.run(info.lastInsertRowid, it.description, it.sub_description, it.rate, it.qty, it.line_total, it.sort_order);
    }
    return info.lastInsertRowid;
  });

  const id = tx();
  const invoice = getFullInvoice(id, userId);
  res.status(201).json(invoice);
});

// PUT /api/invoices/:id
router.put('/:id', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });

  const {
    client_id, invoice_number, date_of_issue, due_date, tax_rate, terms, notes, items, amount_paid, status
  } = req.body || {};

  const finalInvoiceNumber = (invoice_number && invoice_number.trim()) ? invoice_number.trim() : existing.invoice_number;
  const finalClientId = client_id ?? existing.client_id;
  const finalDateOfIssue = date_of_issue ?? existing.date_of_issue;
  const finalDueDate = due_date ?? existing.due_date;
  const finalTerms = terms ?? existing.terms;
  const finalNotes = notes ?? existing.notes;
  const finalAmountPaid = amount_paid != null ? Number(amount_paid) : existing.amount_paid;

  let normalizedItems;
  if (Array.isArray(items)) {
    normalizedItems = items.map((it, idx) => ({
      description: it.description || '',
      sub_description: it.sub_description || '',
      qty: Number(it.qty) || 1,
      rate: Number(it.rate) || 0,
      line_total: it.line_total != null ? Number(it.line_total) : (Number(it.rate) || 0) * (Number(it.qty) || 1),
      sort_order: idx
    }));
  } else {
    normalizedItems = db
      .prepare('SELECT description, sub_description, rate, qty, line_total, sort_order FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC')
      .all(req.params.id);
  }

  const effectiveTaxRate = tax_rate != null ? Number(tax_rate) : (existing.subtotal ? (existing.tax / existing.subtotal) * 100 : 0);
  const { subtotal, tax, total, amount_due } = computeTotals(normalizedItems, effectiveTaxRate, finalAmountPaid);

  let finalStatus = status ?? existing.status;
  if (amount_due <= 0 && total > 0 && finalStatus !== 'void' && finalStatus !== 'draft') {
    finalStatus = 'paid';
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE invoices SET
        invoice_number = ?, client_id = ?, date_of_issue = ?, due_date = ?, status = ?,
        subtotal = ?, tax = ?, total = ?, amount_paid = ?, amount_due = ?,
        terms = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(finalInvoiceNumber, finalClientId, finalDateOfIssue, finalDueDate, finalStatus, subtotal, tax, total, finalAmountPaid, amount_due, finalTerms, finalNotes, req.params.id, userId);

    if (Array.isArray(items)) {
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(req.params.id);
      const insertItem = db.prepare(`
        INSERT INTO invoice_items (invoice_id, description, sub_description, rate, qty, line_total, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const it of normalizedItems) {
        insertItem.run(req.params.id, it.description, it.sub_description, it.rate, it.qty, it.line_total, it.sort_order);
      }
    }
  });
  tx();

  const invoice = getFullInvoice(req.params.id, userId);
  res.json(invoice);
});

router.delete('/:id', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  db.prepare('DELETE FROM invoices WHERE id = ? AND user_id = ?').run(req.params.id, userId);
  res.status(204).end();
});

// POST /api/invoices/:id/send — Sends invoice email via SMTP and marks as sent
router.post('/:id/send', async (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });

  const invoice = getFullInvoice(req.params.id, userId);
  const settings = getUserSettings(userId);

  try {
    await sendInvoiceEmail(invoice, settings);
    db.prepare("UPDATE invoices SET status = 'sent', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(req.params.id, userId);
    const updated = getFullInvoice(req.params.id, userId);
    res.json(updated);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// POST /api/invoices/:id/mark-sent — Manually marks as sent without sending email
router.post('/:id/mark-sent', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });

  db.prepare("UPDATE invoices SET status = 'sent', updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(req.params.id, userId);
  const updated = getFullInvoice(req.params.id, userId);
  res.json(updated);
});

// POST /api/invoices/:id/mark-paid
router.post('/:id/mark-paid', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  const amountPaid = req.body && req.body.amount_paid != null ? Number(req.body.amount_paid) : existing.total;
  const amountDue = Math.max(0, existing.total - amountPaid);
  const newStatus = amountDue <= 0 ? 'paid' : existing.status;
  db.prepare(`
    UPDATE invoices SET amount_paid = ?, amount_due = ?, status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?
  `).run(amountPaid, amountDue, newStatus, req.params.id, userId);
  const invoice = getFullInvoice(req.params.id, userId);
  res.json(invoice);
});

// POST /api/invoices/:id/unmark-paid — Reverts a paid invoice back to unpaid (sent or overdue)
router.post('/:id/unmark-paid', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  const today = new Date().toISOString().slice(0, 10);
  const newStatus = existing.due_date < today ? 'overdue' : 'sent';
  db.prepare(`
    UPDATE invoices SET amount_paid = 0, amount_due = total, status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?
  `).run(newStatus, req.params.id, userId);
  const invoice = getFullInvoice(req.params.id, userId);
  res.json(invoice);
});

// POST /api/invoices/:id/revert-draft — Reverts an invoice back to draft
router.post('/:id/revert-draft', (req, res) => {
  const userId = req.session.userId;
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(req.params.id, userId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  db.prepare(`
    UPDATE invoices SET status = 'draft', updated_at = datetime('now') WHERE id = ? AND user_id = ?
  `).run(req.params.id, userId);
  const invoice = getFullInvoice(req.params.id, userId);
  res.json(invoice);
});

// GET /api/invoices/:id/pdf
router.get('/:id/pdf', async (req, res) => {
  const userId = req.session.userId;
  const invoice = getFullInvoice(req.params.id, userId);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
  const settings = getUserSettings(userId);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="invoice-${invoice.invoice_number}.pdf"`);
  try {
    await generateInvoicePdf(invoice, settings, res);
  } catch (err) {
    console.error('[pdf] generation error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to generate PDF' });
  }
});

module.exports = router;
