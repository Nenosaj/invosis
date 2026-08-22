const nodemailer = require('nodemailer');
const { generateInvoicePdf } = require('./pdf');

/**
 * Build a nodemailer transporter from the app settings object.
 * Returns null if email is not configured.
 */
function createTransporter(settings) {
  if (!settings.smtp_user || !settings.smtp_pass) return null;

  return nodemailer.createTransport({
    host: settings.smtp_host || 'smtp.gmail.com',
    port: Number(settings.smtp_port) || 465,
    secure: (Number(settings.smtp_port) || 465) === 465,
    auth: {
      user: settings.smtp_user,
      pass: settings.smtp_pass,
    },
  });
}

/**
 * Generate a PDF buffer for the given invoice.
 */
function generatePdfBuffer(invoice, settings) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = {
      write(chunk) { chunks.push(chunk); },
      end() { resolve(Buffer.concat(chunks)); },
      on(event, fn) { if (event === 'finish') this._onFinish = fn; return this; },
      emit(event) { if (event === 'finish' && this._onFinish) this._onFinish(); },
    };
    // Use a PassThrough-style approach
    const { PassThrough } = require('stream');
    const pass = new PassThrough();
    const bufs = [];
    pass.on('data', (d) => bufs.push(d));
    pass.on('end', () => resolve(Buffer.concat(bufs)));
    pass.on('error', reject);
    generateInvoicePdf(invoice, settings, pass).catch(reject);
  });
}

/**
 * Send the invoice email to the client when marked as "Sent".
 */
async function sendInvoiceEmail(invoice, settings) {
  const transporter = createTransporter(settings);
  if (!transporter) {
    throw new Error('SMTP email is not configured in Settings. Please set up your email credentials first.');
  }

  const clientEmail = invoice.client && invoice.client.email;
  if (!clientEmail) {
    throw new Error('Contact does not have an email address configured.');
  }

  const fromName = settings.business_name || 'Invosis';
  const fromEmail = settings.smtp_user;
  const currency = invoice.currency || 'AUD';

  // Generate PDF attachment
  let pdfBuffer = null;
  try {
    pdfBuffer = await generatePdfBuffer(invoice, settings);
  } catch (err) {
    console.error('[email] Failed to generate PDF attachment:', err.message);
  }

  const subject = (settings.email_invoice_subject || 'Invoice {number} from {business}')
    .replace('{number}', invoice.invoice_number)
    .replace('{business}', fromName);

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"/></head>
<body style="font-family:Inter,Arial,sans-serif;background:#f8f9fb;margin:0;padding:32px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e8eaed;border-radius:12px;overflow:hidden;">
    <div style="background:#4f46e5;padding:28px 32px;">
      <div style="font-size:22px;font-weight:800;color:#fff;letter-spacing:-0.5px;">${fromName}</div>
      <div style="font-size:13px;color:rgba(255,255,255,0.75);margin-top:4px;">Invoice</div>
    </div>
    <div style="padding:28px 32px;">
      <p style="margin:0 0 20px;color:#374151;font-size:15px;">
        Hi ${invoice.client.name},
      </p>
      <p style="margin:0 0 24px;color:#6b7280;font-size:14px;line-height:1.6;">
        Please find your invoice attached. Here's a summary:
      </p>

      <div style="background:#f8f9fb;border:1px solid #e8eaed;border-radius:8px;padding:20px 24px;margin-bottom:24px;">
        <table style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="font-size:12px;color:#9ca3af;padding:4px 0;text-transform:uppercase;letter-spacing:0.05em;">Invoice Number</td>
            <td style="font-size:14px;color:#1f2937;font-weight:600;text-align:right;padding:4px 0;">${invoice.invoice_number}</td>
          </tr>
          <tr>
            <td style="font-size:12px;color:#9ca3af;padding:4px 0;text-transform:uppercase;letter-spacing:0.05em;">Date of Issue</td>
            <td style="font-size:14px;color:#1f2937;text-align:right;padding:4px 0;">${invoice.date_of_issue}</td>
          </tr>
          <tr>
            <td style="font-size:12px;color:#9ca3af;padding:4px 0;text-transform:uppercase;letter-spacing:0.05em;">Due Date</td>
            <td style="font-size:14px;color:#1f2937;font-weight:600;text-align:right;padding:4px 0;">${invoice.due_date}</td>
          </tr>
          <tr style="border-top:1px solid #e8eaed;">
            <td style="font-size:14px;color:#1f2937;font-weight:700;padding:12px 0 4px;">Total</td>
            <td style="font-size:18px;color:#4f46e5;font-weight:800;text-align:right;padding:12px 0 4px;">$${Number(invoice.total || 0).toFixed(2)} ${currency}</td>
          </tr>
          ${invoice.amount_paid > 0 ? `
          <tr>
            <td style="font-size:12px;color:#059669;padding:2px 0;">Amount Paid</td>
            <td style="font-size:13px;color:#059669;text-align:right;padding:2px 0;">-$${Number(invoice.amount_paid).toFixed(2)}</td>
          </tr>
          <tr>
            <td style="font-size:14px;color:#dc2626;font-weight:700;padding:4px 0;">Amount Due</td>
            <td style="font-size:16px;color:#dc2626;font-weight:800;text-align:right;padding:4px 0;">$${Number(invoice.amount_due).toFixed(2)} ${currency}</td>
          </tr>` : ''}
        </table>
      </div>

      ${invoice.terms ? `
      <div style="background:#f9fafb;border-radius:8px;padding:16px;margin-bottom:20px;font-size:13px;color:#4b5563;white-space:pre-wrap;">
        <strong>Payment Instructions:</strong><br/>
        ${invoice.terms}
      </div>` : ''}

      <p style="color:#6b7280;font-size:13px;margin:0;">
        A PDF copy is attached for your records. If you have any questions, please reply to this email.
      </p>

      <p style="color:#9ca3af;font-size:12px;margin-top:24px;border-top:1px solid #e8eaed;padding-top:16px;">
        ${fromName}${settings.business_email ? ` &bull; <a href="mailto:${settings.business_email}" style="color:#4f46e5;">${settings.business_email}</a>` : ''}
      </p>
    </div>
  </div>
</body>
</html>`;

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to: clientEmail,
    subject,
    html,
    attachments: pdfBuffer ? [{
      filename: `invoice-${invoice.invoice_number}.pdf`,
      content: pdfBuffer,
      contentType: 'application/pdf',
    }] : [],
  };

  const info = await transporter.sendMail(mailOptions);
  console.log(`[email] Invoice email sent to ${clientEmail} — ${info.messageId}`);
  return { sent: true, to: clientEmail, messageId: info.messageId };
}

/**
 * Send a reminder email to the client (due_soon or overdue).
 */
async function sendReminderEmail(invoice, settings, type) {
  const transporter = createTransporter(settings);
  if (!transporter) return { skipped: true, reason: 'SMTP not configured' };

  const clientEmail = invoice.client && invoice.client.email;
  if (!clientEmail) return { skipped: true, reason: 'Client has no email' };

  const fromName = settings.business_name || 'Invosis';
  const currency = invoice.currency || 'AUD';
  const isOverdue = type === 'overdue';

  const subject = isOverdue
    ? `Overdue: Invoice ${invoice.invoice_number} — Action Required`
    : `Reminder: Invoice ${invoice.invoice_number} due on ${invoice.due_date}`;

  const accentColor = isOverdue ? '#dc2626' : '#4f46e5';
  const bannerBg = isOverdue ? '#dc2626' : '#4f46e5';
  const label = isOverdue ? 'OVERDUE' : 'PAYMENT REMINDER';
  const message = isOverdue
    ? `This invoice was due on <strong>${invoice.due_date}</strong> and is now overdue. Please arrange payment at your earliest convenience.`
    : `This is a friendly reminder that the invoice below is due on <strong>${invoice.due_date}</strong>.`;

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"/></head>
<body style="font-family:Inter,Arial,sans-serif;background:#f8f9fb;margin:0;padding:32px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e8eaed;border-radius:12px;overflow:hidden;">
    <div style="background:${bannerBg};padding:28px 32px;">
      <div style="font-size:11px;font-weight:700;color:rgba(255,255,255,0.7);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:6px;">${label}</div>
      <div style="font-size:22px;font-weight:800;color:#fff;">${fromName}</div>
    </div>
    <div style="padding:28px 32px;">
      <p style="margin:0 0 16px;color:#374151;font-size:15px;">Hi ${invoice.client.name},</p>
      <p style="margin:0 0 24px;color:#6b7280;font-size:14px;line-height:1.6;">${message}</p>

      <div style="background:#f8f9fb;border:1px solid #e8eaed;border-radius:8px;padding:20px 24px;margin-bottom:24px;">
        <table style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="font-size:12px;color:#9ca3af;padding:4px 0;text-transform:uppercase;letter-spacing:0.05em;">Invoice</td>
            <td style="font-size:14px;color:#1f2937;font-weight:600;text-align:right;">${invoice.invoice_number}</td>
          </tr>
          <tr>
            <td style="font-size:12px;color:#9ca3af;padding:4px 0;text-transform:uppercase;letter-spacing:0.05em;">Due Date</td>
            <td style="font-size:14px;color:${accentColor};font-weight:600;text-align:right;">${invoice.due_date}</td>
          </tr>
          <tr><td colspan="2" style="border-top:1px solid #e8eaed;padding-top:12px;"></td></tr>
          <tr>
            <td style="font-size:14px;color:#1f2937;font-weight:700;">Amount Due</td>
            <td style="font-size:20px;color:${accentColor};font-weight:800;text-align:right;">${currency} $${Number(invoice.amount_due).toLocaleString('en-AU', { minimumFractionDigits: 2 })}</td>
          </tr>
        </table>
      </div>

      ${invoice.terms ? `
      <div style="margin-bottom:20px;">
        <div style="font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">Payment Information</div>
        <div style="font-size:13px;color:#4b5563;white-space:pre-line;line-height:1.6;">${invoice.terms}</div>
      </div>` : ''}

      <p style="color:#9ca3af;font-size:12px;margin-top:24px;border-top:1px solid #e8eaed;padding-top:16px;">
        ${fromName}${settings.business_email ? ` &bull; <a href="mailto:${settings.business_email}" style="color:#4f46e5;">${settings.business_email}</a>` : ''}
      </p>
    </div>
  </div>
</body>
</html>`;

  try {
    const info = await transporter.sendMail({
      from: `"${fromName}" <${settings.smtp_user}>`,
      to: clientEmail,
      subject,
      html,
    });
    console.log(`[email] Reminder (${type}) sent to ${clientEmail} — ${info.messageId}`);
    return { sent: true, to: clientEmail, messageId: info.messageId };
  } catch (err) {
    console.error(`[email] Failed to send reminder to ${clientEmail}:`, err.message);
    return { sent: false, error: err.message };
  }
}

module.exports = { sendInvoiceEmail, sendReminderEmail };
