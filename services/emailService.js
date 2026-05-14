/**
 * services/emailService.js
 * ────────────────────────
 * Sends notification emails for referral lifecycle events.
 * Uses nodemailer with Microsoft 365 SMTP.
 */

const nodemailer = require('nodemailer');
const config = require('../config');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!config.smtpUser || !config.smtpPass) {
    console.log('[EMAIL] SMTP not configured — skipping email');
    return null;
  }
  transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass,
    },
  });
  return transporter;
}

/**
 * Send an email notification.
 * @param {string} subject
 * @param {string} htmlBody
 * @param {string} [to] — defaults to config.notifyEmails
 */
async function sendNotification(subject, htmlBody, to) {
  const t = getTransporter();
  if (!t) return;

  const recipients = to || config.notifyEmails;
  if (!recipients) {
    console.log('[EMAIL] No recipients configured — skipping');
    return;
  }

  try {
    const info = await t.sendMail({
      from: `"Alembico Referrals" <${config.smtpUser}>`,
      to: recipients,
      subject,
      html: htmlBody,
    });
    console.log(`[EMAIL] Sent: ${subject} → ${recipients} (${info.messageId})`);
  } catch (err) {
    console.error(`[EMAIL] Failed to send "${subject}":`, err.message);
  }
}

// ── Pre-built notification templates ──────────────────

function notifyNewReferral({ referralId, patientName, category, requester, reason }) {
  const subject = `New Referral: ${category} for ${patientName}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px;">
      <div style="background: linear-gradient(135deg, #1a73e8, #0d47a1); color: white; padding: 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin:0;">New Referral Received</h2>
      </div>
      <div style="border: 1px solid #e0e0e0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <table style="width:100%; border-collapse:collapse;">
          <tr><td style="padding:6px 0; color:#666;">Referral ID</td><td style="padding:6px 0;"><strong>${referralId}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Patient</td><td style="padding:6px 0;"><strong>${patientName}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Category</td><td style="padding:6px 0;">${category}</td></tr>
          <tr><td style="padding:6px 0; color:#666;">Referred by</td><td style="padding:6px 0;">${requester}</td></tr>
          <tr><td style="padding:6px 0; color:#666;">Reason</td><td style="padding:6px 0;">${(reason || '').substring(0, 300)}</td></tr>
        </table>
        <div style="margin-top:16px;">
          <a href="${config.baseUrl}/dashboard" style="display:inline-block; padding:10px 20px; background:#1a73e8; color:white; text-decoration:none; border-radius:4px;">View in Dashboard</a>
          <a href="https://test.cognisantmd.com/site/referrals/ReferralAuthenticated.html?ref=${referralId}" style="display:inline-block; padding:10px 20px; background:#5f6368; color:white; text-decoration:none; border-radius:4px; margin-left:8px;">View in Ocean</a>
        </div>
      </div>
    </div>`;
  return sendNotification(subject, html);
}

function notifyStatusChange({ referralId, patientName, category, oldStatus, newStatus, businessStatus }) {
  const statusColors = {
    accepted: '#2e7d32', rejected: '#c62828', scheduled: '#1565c0',
    completed: '#2e7d32', cancelled: '#616161', ordered: '#e65100',
  };
  const color = statusColors[newStatus] || '#333';
  const subject = `Referral Status Update: ${patientName} — ${newStatus.toUpperCase()}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px;">
      <div style="background: linear-gradient(135deg, #1a73e8, #0d47a1); color: white; padding: 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin:0;">Referral Status Update</h2>
      </div>
      <div style="border: 1px solid #e0e0e0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <div style="text-align:center; margin-bottom:16px;">
          <span style="display:inline-block; padding:8px 24px; background:${color}; color:white; border-radius:20px; font-size:18px; font-weight:600;">${newStatus.toUpperCase()}</span>
        </div>
        <table style="width:100%; border-collapse:collapse;">
          <tr><td style="padding:6px 0; color:#666;">Referral ID</td><td style="padding:6px 0;"><strong>${referralId}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Patient</td><td style="padding:6px 0;"><strong>${patientName || 'Unknown'}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Category</td><td style="padding:6px 0;">${category || ''}</td></tr>
          ${oldStatus ? `<tr><td style="padding:6px 0; color:#666;">Previous Status</td><td style="padding:6px 0;">${oldStatus}</td></tr>` : ''}
          ${businessStatus ? `<tr><td style="padding:6px 0; color:#666;">Detail</td><td style="padding:6px 0;">${businessStatus}</td></tr>` : ''}
        </table>
        <div style="margin-top:16px;">
          <a href="${config.baseUrl}/dashboard" style="display:inline-block; padding:10px 20px; background:#1a73e8; color:white; text-decoration:none; border-radius:4px;">View in Dashboard</a>
        </div>
      </div>
    </div>`;
  return sendNotification(subject, html);
}

function notifyAppointment({ referralId, patientName, appointmentStart, appointmentEnd, description }) {
  const subject = `Appointment Scheduled: ${patientName}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px;">
      <div style="background: linear-gradient(135deg, #1a73e8, #0d47a1); color: white; padding: 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin:0;">Appointment Scheduled</h2>
      </div>
      <div style="border: 1px solid #e0e0e0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <table style="width:100%; border-collapse:collapse;">
          <tr><td style="padding:6px 0; color:#666;">Referral ID</td><td style="padding:6px 0;"><strong>${referralId}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Patient</td><td style="padding:6px 0;"><strong>${patientName || 'Unknown'}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Start</td><td style="padding:6px 0;">${appointmentStart || 'TBD'}</td></tr>
          <tr><td style="padding:6px 0; color:#666;">End</td><td style="padding:6px 0;">${appointmentEnd || 'TBD'}</td></tr>
          ${description ? `<tr><td style="padding:6px 0; color:#666;">Description</td><td style="padding:6px 0;">${description}</td></tr>` : ''}
        </table>
        <div style="margin-top:16px;">
          <a href="${config.baseUrl}/dashboard" style="display:inline-block; padding:10px 20px; background:#1a73e8; color:white; text-decoration:none; border-radius:4px;">View in Dashboard</a>
        </div>
      </div>
    </div>`;
  return sendNotification(subject, html);
}

function notifyReferralCancelled({ referralId, patientName, reason }) {
  const subject = `Referral Cancelled: ${patientName}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px;">
      <div style="background: #c62828; color: white; padding: 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin:0;">Referral Cancelled</h2>
      </div>
      <div style="border: 1px solid #e0e0e0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <table style="width:100%; border-collapse:collapse;">
          <tr><td style="padding:6px 0; color:#666;">Referral ID</td><td style="padding:6px 0;"><strong>${referralId}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Patient</td><td style="padding:6px 0;"><strong>${patientName || 'Unknown'}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Reason</td><td style="padding:6px 0;">${reason || 'No reason provided'}</td></tr>
        </table>
        <div style="margin-top:16px;">
          <a href="${config.baseUrl}/dashboard" style="display:inline-block; padding:10px 20px; background:#1a73e8; color:white; text-decoration:none; border-radius:4px;">View in Dashboard</a>
        </div>
      </div>
    </div>`;
  return sendNotification(subject, html);
}

function notifyCommunication({ referralId, patientName, messageText, sender }) {
  const subject = `New Message on Referral: ${patientName}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px;">
      <div style="background: linear-gradient(135deg, #1a73e8, #0d47a1); color: white; padding: 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin:0;">New Message on Referral</h2>
      </div>
      <div style="border: 1px solid #e0e0e0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <table style="width:100%; border-collapse:collapse;">
          <tr><td style="padding:6px 0; color:#666;">Referral ID</td><td style="padding:6px 0;"><strong>${referralId}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">Patient</td><td style="padding:6px 0;"><strong>${patientName || 'Unknown'}</strong></td></tr>
          <tr><td style="padding:6px 0; color:#666;">From</td><td style="padding:6px 0;">${sender || 'Unknown'}</td></tr>
        </table>
        <div style="margin-top:12px; padding:12px; background:#f5f5f5; border-radius:4px; border-left:3px solid #1a73e8;">
          ${messageText || 'No content'}
        </div>
        <div style="margin-top:16px;">
          <a href="${config.baseUrl}/dashboard" style="display:inline-block; padding:10px 20px; background:#1a73e8; color:white; text-decoration:none; border-radius:4px;">View in Dashboard</a>
        </div>
      </div>
    </div>`;
  return sendNotification(subject, html);
}

module.exports = {
  sendNotification,
  notifyNewReferral,
  notifyStatusChange,
  notifyAppointment,
  notifyReferralCancelled,
  notifyCommunication,
};
