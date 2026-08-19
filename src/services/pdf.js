const PDFDocument = require('pdfkit');

function money(n) {
  const num = Number(n || 0);
  return num.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(d) {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return d;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Streams a PDF for the given invoice directly to the writable stream `out` (e.g. an Express response).
 */
function generateInvoicePdf(invoice, settings, out) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    doc.on('error', reject);
    doc.pipe(out);
    out.on('finish', resolve);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;
    const right = doc.page.margins.left + pageWidth;

    const gray = '#555555';
    const lightGray = '#888888';
    const black = '#111111';
    const lineColor = '#222222';
    const rowLine = '#dddddd';

    // ---- Header: business name/country, right aligned ----
    doc.font('Helvetica-Bold').fontSize(11).fillColor(black);
    doc.text(settings.business_name || '', left, 50, { width: pageWidth, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor(gray);
    if (settings.business_country) {
      doc.text(settings.business_country, { width: pageWidth, align: 'right' });
    }

    // ---- Billed To / Date of Issue / Invoice Number / Amount Due ----
    const infoTop = 110;
    const colWidth = pageWidth / 4;

    // Billed To
    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray)
      .text('Billed To', left, infoTop, { width: colWidth });
    doc.font('Helvetica').fontSize(10).fillColor(black)
      .text(invoice.client ? invoice.client.name : '', left, infoTop + 14, { width: colWidth });
    if (invoice.client && invoice.client.address) {
      doc.fillColor(gray).fontSize(9)
        .text(invoice.client.address, left, doc.y, { width: colWidth });
    }

    // Date of Issue / Due Date
    const col2X = left + colWidth;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray)
      .text('Date of Issue', col2X, infoTop, { width: colWidth });
    doc.font('Helvetica').fontSize(10).fillColor(black)
      .text(formatDate(invoice.date_of_issue), col2X, infoTop + 14, { width: colWidth });

    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray)
      .text('Due Date', col2X, infoTop + 40, { width: colWidth });
    doc.font('Helvetica').fontSize(10).fillColor(black)
      .text(formatDate(invoice.due_date), col2X, infoTop + 54, { width: colWidth });

    // Invoice Number
    const col3X = left + colWidth * 2;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray)
      .text('Invoice Number', col3X, infoTop, { width: colWidth });
    doc.font('Helvetica').fontSize(10).fillColor(black)
      .text(invoice.invoice_number, col3X, infoTop + 14, { width: colWidth });

    // Amount Due
    const col4X = left + colWidth * 3;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray)
      .text(`Amount Due (${invoice.currency || 'AUD'})`, col4X, infoTop, { width: colWidth, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(20).fillColor(black)
      .text(`$${money(invoice.amount_due)}`, col4X, infoTop + 12, { width: colWidth, align: 'right' });

    // ---- Divider ----
    let y = infoTop + 100;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(1.5).strokeColor(lineColor).stroke();
    y += 15;

    // ---- Table header ----
    const descX = left;
    const rateX = left + pageWidth * 0.55;
    const qtyX = left + pageWidth * 0.75;
    const totalX = left + pageWidth * 0.85;
    const totalW = right - totalX;

    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray);
    doc.text('Description', descX, y);
    doc.text('Rate', rateX, y, { width: qtyX - rateX - 10, align: 'right' });
    doc.text('Qty', qtyX, y, { width: totalX - qtyX - 10, align: 'right' });
    doc.text('Line Total', totalX, y, { width: totalW, align: 'right' });
    y += 16;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.75).strokeColor(rowLine).stroke();
    y += 10;

    // ---- Line items ----
    doc.font('Helvetica').fontSize(10).fillColor(black);
    for (const item of invoice.items) {
      const rowStartY = y;
      doc.font('Helvetica').fontSize(10).fillColor(black)
        .text(item.description, descX, y, { width: rateX - descX - 10 });
      let afterDescY = doc.y;
      if (item.sub_description) {
        doc.font('Helvetica').fontSize(8).fillColor(lightGray)
          .text(item.sub_description, descX, afterDescY, { width: rateX - descX - 10 });
        afterDescY = doc.y;
      }

      doc.font('Helvetica').fontSize(10).fillColor(black)
        .text(`$${money(item.rate)}`, rateX, rowStartY, { width: qtyX - rateX - 10, align: 'right' });
      doc.text(String(item.qty), qtyX, rowStartY, { width: totalX - qtyX - 10, align: 'right' });
      doc.text(`$${money(item.line_total)}`, totalX, rowStartY, { width: totalW, align: 'right' });

      y = Math.max(afterDescY, rowStartY + 14) + 10;
      doc.moveTo(left, y - 5).lineTo(right, y - 5).lineWidth(0.5).strokeColor(rowLine).stroke();
    }

    // ---- Totals block ----
    y += 10;
    const summaryLabelW = 130;
    const summaryX = right - summaryLabelW - totalW;

    function summaryRow(label, value, opts = {}) {
      doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 10).fillColor(opts.color || black);
      doc.text(label, summaryX, y, { width: summaryLabelW, align: 'right' });
      doc.text(value, totalX, y, { width: totalW, align: 'right' });
      y += opts.gap || 16;
    }

    summaryRow('Subtotal', money(invoice.subtotal), { color: gray });
    summaryRow('Tax', money(invoice.tax), { color: gray });
    y += 4;
    doc.moveTo(summaryX, y - 8).lineTo(right, y - 8).lineWidth(0.5).strokeColor(rowLine).stroke();
    summaryRow('Total', money(invoice.total));
    summaryRow('Amount Paid', money(invoice.amount_paid), { color: gray });
    y += 4;
    doc.moveTo(summaryX, y - 8).lineTo(right, y - 8).lineWidth(0.5).strokeColor(rowLine).stroke();
    summaryRow(`Amount Due (${invoice.currency || 'AUD'})`, `$${money(invoice.amount_due)}`, { bold: true, size: 11 });

    // ---- Terms / payment info ----
    y += 20;
    if (invoice.terms) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor(gray).text('Terms', left, y);
      y = doc.y + 4;
      doc.font('Helvetica').fontSize(9).fillColor(black).text(invoice.terms, left, y, { width: pageWidth * 0.6 });
    }

    if (invoice.notes) {
      doc.moveDown(1);
      doc.font('Helvetica').fontSize(9).fillColor(gray).text(invoice.notes, left, doc.y, { width: pageWidth * 0.6 });
    }

    doc.end();
  });
}

module.exports = { generateInvoicePdf };
