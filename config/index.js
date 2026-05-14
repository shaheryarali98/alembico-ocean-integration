/**
 * config/index.js
 * ───────────────
 * Centralises every environment variable in one place.
 * Other files import from here instead of reading process.env directly.
 */

require('dotenv').config();

const config = {
  port: parseInt(process.env.PORT, 10) || 3000,
  baseUrl: process.env.BASE_URL || 'https://dev.alembico.com',
  domain: process.env.DOMAIN || 'dev.alembico.com',
  oceanSiteNumber: process.env.OCEAN_SITE_NUMBER || '9723',
  jwtSecret: process.env.JWT_SECRET || 'change-me-to-a-real-secret',
  // clientId and clientSecret are the credentials you give to OceanMD
  // so their SMART app can authenticate with this server
  clientId: process.env.CLIENT_ID || 'alembico-ocean-client',
  clientSecret: process.env.CLIENT_SECRET || 'change-me-to-a-real-secret',
  // Ocean site encryption key (pre-authorizes browser so users skip the encryption prompt)
  oceanEncryptionKey: process.env.OCEAN_ENCRYPTION_KEY || '',
  // SMTP email notifications
  smtpHost: process.env.SMTP_HOST || 'smtp.office365.com',
  smtpPort: parseInt(process.env.SMTP_PORT, 10) || 587,
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  notifyEmails: process.env.NOTIFY_EMAILS || '',
  // Dashboard login
  adminUser: process.env.ADMIN_USER || 'alembico',
  adminPass: process.env.ADMIN_PASS || 'Ocean@2026!',
  sessionSecret: process.env.SESSION_SECRET || 'alembico-session-k3y-2026',
  // External physician view integration
  physicianAppUrl: process.env.PHYSICIAN_APP_URL || '',
  integrationSharedSecret: process.env.INTEGRATION_SHARED_SECRET || '',
};

module.exports = config;
