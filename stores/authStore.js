/**
 * stores/authStore.js
 * ───────────────────
 * In-memory stores for authorization codes and sessions.
 * In production, replace with a database or Redis.
 */

const crypto = require('crypto');

// Map: authCode -> { clientId, redirectUri, scope, patientId, userId, createdAt, codeChallenge, codeChallengeMethod }
const authCodes = new Map();

// Map: referralId -> { status, patientId, serviceRequest, tasks, appointments, communications, updatedAt }
const referrals = new Map();

// Map: notificationId -> { referralId, type, message, timestamp, read }
const notifications = [];

// Map: launchToken -> { context..., createdAt, expiresAt }
const launchTokens = new Map();

/**
 * Generate and store a new authorization code.
 */
function createAuthCode(params) {
  const code = crypto.randomBytes(32).toString('hex');
  authCodes.set(code, {
    ...params,
    createdAt: Date.now(),
  });
  // Expire after 10 minutes
  setTimeout(() => authCodes.delete(code), 10 * 60 * 1000);
  return code;
}

/**
 * Consume an authorization code (one-time use).
 */
function consumeAuthCode(code) {
  const data = authCodes.get(code);
  if (!data) return null;
  authCodes.delete(code);
  // Check if code is expired (10 min)
  if (Date.now() - data.createdAt > 10 * 60 * 1000) return null;
  return data;
}

/**
 * Store/update a referral.
 */
function upsertReferral(referralId, data) {
  const existing = referrals.get(referralId) || { statusHistory: [] };
  const update = { ...existing, ...data, updatedAt: Date.now() };

  // Track status transitions in history
  if (data.status && data.status !== existing.status) {
    update.statusHistory = [
      ...(existing.statusHistory || []),
      {
        status: data.status,
        timestamp: Date.now(),
        note: data.businessStatus || '',
      },
    ];
  } else {
    update.statusHistory = existing.statusHistory || [];
  }

  referrals.set(referralId, update);
}

function getReferral(referralId) {
  return referrals.get(referralId) || null;
}

function getAllReferrals() {
  return Array.from(referrals.entries()).map(([id, data]) => ({ id, ...data }));
}

/**
 * Add a notification.
 */
function addNotification(notification) {
  notifications.push({
    id: crypto.randomBytes(8).toString('hex'),
    timestamp: Date.now(),
    read: false,
    ...notification,
  });
}

function getNotifications(limit = 50) {
  return notifications.slice(-limit).reverse();
}

function markNotificationRead(notificationId) {
  const n = notifications.find((x) => x.id === notificationId);
  if (n) n.read = true;
}

/**
 * Create a short-lived launch token used to transfer context to external physician UIs.
 */
function createLaunchToken(context, ttlMs = 5 * 60 * 1000) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  launchTokens.set(token, {
    ...context,
    createdAt: now,
    expiresAt: now + ttlMs,
  });

  setTimeout(() => {
    launchTokens.delete(token);
  }, ttlMs);

  return token;
}

/**
 * One-time consume of launch token context.
 */
function consumeLaunchToken(token) {
  const payload = launchTokens.get(token);
  if (!payload) return null;
  launchTokens.delete(token);
  if (Date.now() > payload.expiresAt) return null;
  return payload;
}

/**
 * Store the user-supplied Ocean referral URL (with accessKey) for a referral.
 */
function setOceanReferralUrl(referralId, url) {
  const existing = referrals.get(referralId);
  if (!existing) return false;
  referrals.set(referralId, { ...existing, oceanReferralUrl: url, updatedAt: Date.now() });
  return true;
}

/**
 * Reset a referral back to 'ordered' state (for testing).
 */
function resetReferral(referralId) {
  const existing = referrals.get(referralId);
  if (!existing) return false;
  referrals.set(referralId, {
    ...existing,
    status: 'ordered',
    statusHistory: [{ status: 'ordered', timestamp: existing.statusHistory?.[0]?.timestamp || Date.now(), note: 'Reset to ordered' }],
    appointmentStatus: undefined,
    appointmentStart: undefined,
    appointmentEnd: undefined,
    appointmentDescription: undefined,
    taskStatus: undefined,
    businessStatus: undefined,
    updatedAt: Date.now(),
  });
  return true;
}

module.exports = {
  createAuthCode,
  consumeAuthCode,
  createLaunchToken,
  consumeLaunchToken,
  upsertReferral,
  getReferral,
  getAllReferrals,
  resetReferral,
  setOceanReferralUrl,
  addNotification,
  getNotifications,
  markNotificationRead,
};
