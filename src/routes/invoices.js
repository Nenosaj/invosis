const express = require('express');
const db = require('../db');
const { generateInvoicePdf } = require('../services/pdf');
const { sendInvoiceEmail } = require('../services/email');

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  return s;
}

const router = express.Router();

function nextInvoiceNumber() {
  const prefixRow = db.prepare("SELECT value FROM settings WHERE key = 'invoice_number_prefix'").get();
  const prefix = (prefixRow && prefixRow.value) || '';
  const row = db.prepare('SELECT invoice_number FROM invoices ORDER BY id DESC LIMIT 1').get();
  let nextNum = 1;
  if (row && row.invoice_number) {
    const digits = row.invoice_number.replace(prefix, '').replace(/\D/g, '');
    const parsed = parseInt(digits, 10);
    if (!Number.isNaN(parsed)) nextNum = parsed + 1;
  }
  return `${prefix}${String(nextNum).padStart(7, '0')}`;
}

function getFullInvoice(id) {
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  if (!invoice) return null;
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(invoice.client_id);
  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC, id ASC')
    .all(id);
  return { ...invoice, client, items };
}

function computeTotals(items, taxRate = 0, amountPaid = 0) {
  const subtotal = items.reduce((sum, it) => sum + Number(it.line_total || 0), 0);
  const tax = subtotal * (Number(taxRate) / 100);
  const total = subtotal + tax;
  const amount_due = Math.max(0, total - Number(amountPaid || 0));
  return { subtotal, tax, total, amount_due };
}

// GET /api/invoices?status=sent&overdue=true
router.get('/', (req, res) => {
  const { status, overdue } = req.query;
  let query = 'SELECT * FROM invoices';
  const conditions = [];
  const params = [];

  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }
  if (overdue === 'true') {
    conditions.push("status = 'sent' AND due_date < date('now')");
  }
  if (conditions.length) query += ' WHERE ' + conditions.join(' AND ');
  query += ' ORDER BY date_of_issue DESC, id DESC';

  const invoices = db.prepare(query).all(...params);
  const withClients = invoices.map((inv) => {
    const client = db.prepare('SELECT id, name, email FROM clients WHERE id = ?').get(inv.client_id);
    return { ...inv, client };
  });
  res.json(withClients);
});

router.get('/:id', (req, res) => {
  const invoice = getFullInvoice(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
  res.json(invoice);
});

// POST /api/invoices
// body: { client_id, date_of_issue, due_date, tax_rate, terms, notes, items: [{description, sub_description, rate, qty}] }
router.post('/', (req, res) => {
  const { client_id, invoice_number: reqInvoiceNumber, date_of_issue, due_date, tax_rate = 0, terms, notes, items } = req.body || {};

  if (!client_id || !date_of_issue || !due_date || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'client_id, date_of_issue, due_date, and at least one item are required' });
  }
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(client_id);
  if (!client) return res.status(400).json({ error: 'client_id does not reference an existing client' });

  const normalizedItems = items.map((it, idx) => ({
    description: it.description || '',
    sub_description: it.sub_description || '',
    rate: Number(it.rate) || 0,
    qty: Number(it.qty) || 1,
    line_total: it.line_total != null ? Number(it.line_total) : (Number(it.rate) || 0) * (Number(it.qty) || 1),
    sort_order: idx
  }));

  const { subtotal, tax, total, amount_due } = computeTotals(normalizedItems, tax_rate, 0);
  const invoice_number = (reqInvoiceNumber && reqInvoiceNumber.trim()) || nextInvoiceNumber();

  const insertInvoice = db.prepare(`
    INSERT INTO invoices
      (invoice_number, client_id, date_of_issue, due_date, status, currency, subtotal, tax, total, amount_paid, amount_due, terms, notes)
    VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, 0, ?, ?, ?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO invoice_items (invoice_id, description, sub_description, rate, qty, line_total, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const currencyRow = db.prepare("SELECT value FROM settings WHERE key = 'currency'").get();
  const currency = (currencyRow && currencyRow.value) || 'AUD';

  const tx = db.transaction(() => {
    const info = insertInvoice.run(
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
  const invoice = getFullInvoice(id);
  res.status(201).json(invoice);
});

// PUT /api/invoices/:id  - full update (status, dates, terms, items, tax_rate)
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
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
      rate: Number(it.rate) || 0,
      qty: Number(it.qty) || 1,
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
      WHERE id = ?
    `).run(finalInvoiceNumber, finalClientId, finalDateOfIssue, finalDueDate, finalStatus, subtotal, tax, total, finalAmountPaid, amount_due, finalTerms, finalNotes, req.params.id);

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

  const invoice = getFullInvoice(req.params.id);
  res.json(invoice);
});

router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  db.prepare('DELETE FROM invoices WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

// POST /api/invoices/:id/send  -> marks as sent, emails client
router.post('/:id/send', async (req, res) => {
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  db.prepare("UPDATE invoices SET status = 'sent', updated_at = datetime('now') WHERE id = ?").run(req.params.id);
  const invoice = getFullInvoice(req.params.id);
  // Send invoice email to client (non-blocking)
  const settings = getSettings();
  sendInvoiceEmail(invoice, settings).catch((err) => console.error('[email] sendInvoiceEmail error:', err.message));
  res.json(invoice);
});

// POST /api/invoices/:id/mark-paid  body: { amount_paid } optional, defaults to full total
router.post('/:id/mark-paid', (req, res) => {
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Invoice not found' });
  const amountPaid = req.body && req.body.amount_paid != null ? Number(req.body.amount_paid) : existing.total;
  const amountDue = Math.max(0, existing.total - amountPaid);
  const newStatus = amountDue <= 0 ? 'paid' : existing.status;
  db.prepare(`
    UPDATE invoices SET amount_paid = ?, amount_due = ?, status = ?, updated_at = datetime('now') WHERE id = ?
  `).run(amountPaid, amountDue, newStatus, req.params.id);
  const invoice = getFullInvoice(req.params.id);
  res.json(invoice);
});

// GET /api/invoices/:id/pdf
router.get('/:id/pdf', async (req, res) => {
  const invoice = getFullInvoice(req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
  const settingsRows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  for (const row of settingsRows) settings[row.key] = row.value;

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="invoice-${invoice.invoice_number}.pdf"`);
  try {
    await generateInvoicePdf(invoice, settings, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to generate PDF' });
  }
});

module.exports = router;
