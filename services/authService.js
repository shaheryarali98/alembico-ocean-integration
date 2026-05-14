/**
 * services/authService.js
 * ───────────────────────
 * Real OAuth 2.0 + SMART on FHIR authorization code flow.
 * Generates proper JWT id_tokens signed with RS256.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');
const keyService = require('./keyService');
const store = require('../stores/authStore');

/**
 * Validates the minimum required query params for an /authorize request.
 */
function validateAuthorizeParams(query) {
  const required = ['response_type', 'client_id', 'redirect_uri', 'scope'];
  const missing = required.filter((p) => !query[p]);

  if (missing.length > 0) {
    return { valid: false, missing };
  }
  if (query.response_type !== 'code') {
    return { valid: false, error: 'unsupported_response_type' };
  }
  if (query.client_id !== config.clientId) {
    return { valid: false, error: 'invalid_client_id' };
  }
  return { valid: true };
}

/**
 * Validates client credentials from the token request.
 * Supports both client_secret_basic (Authorization header) and client_secret_post (body).
 */
function validateClientCredentials(req) {
  let clientId, clientSecret;

  // Check Authorization header (Basic auth)
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Basic ')) {
    const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
    const colonIdx = decoded.indexOf(':');
    if (colonIdx > -1) {
      clientId = decodeURIComponent(decoded.substring(0, colonIdx));
      clientSecret = decodeURIComponent(decoded.substring(colonIdx + 1));
    }
  }

  // Fall back to body params
  if (!clientId) {
    clientId = req.body.client_id;
    clientSecret = req.body.client_secret;
  }

  if (clientId !== config.clientId) {
    return { valid: false, error: 'invalid_client' };
  }
  if (clientSecret !== config.clientSecret) {
    return { valid: false, error: 'invalid_client_secret' };
  }
  return { valid: true, clientId };
}

/**
 * Validates PKCE code_verifier against stored code_challenge.
 */
function validatePkce(codeVerifier, codeChallenge, method) {
  if (!codeChallenge) return true; // PKCE optional if not sent during authorize
  if (!codeVerifier) return false;

  if (method === 'S256') {
    const hash = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    return hash === codeChallenge;
  }
  // plain method
  return codeVerifier === codeChallenge;
}

/**
 * Builds a signed JWT id_token per OIDC / SMART spec.
 */
function buildIdToken({ userId, clientId, nonce, patientId }) {
  const payload = {
    iss: `${config.baseUrl}/fhir`,
    sub: userId || 'alembico-user-1',
    aud: clientId || config.clientId,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    // SMART SSO linkage: 'sub' maps to POS user ID
    fhirUser: `${config.baseUrl}/fhir/Practitioner/${userId || 'alembico-user-1'}`,
    profile: `${config.baseUrl}/fhir/Practitioner/${userId || 'alembico-user-1'}`,
  };

  if (nonce) payload.nonce = nonce;

  return jwt.sign(payload, keyService.privateKeyPem, {
    algorithm: 'RS256',
    keyid: keyService.KID,
  });
}

/**
 * Builds the real token response with signed JWT and patient context.
 */
function buildTokenResponse({ authData, serviceRequestId }) {
  const accessToken = crypto.randomBytes(32).toString('hex');
  const idToken = buildIdToken({
    userId: authData.userId,
    clientId: authData.clientId,
    nonce: authData.nonce,
    patientId: authData.patientId,
  });

  const response = {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: 3600,
    scope: authData.scope,
    id_token: idToken,
    patient: authData.patientId || 'patient-1',
  };

  // If there's a linked ServiceRequest, include fhirContext per SMART spec
  if (serviceRequestId) {
    response.fhirContext = [
      { reference: `ServiceRequest/${serviceRequestId}` },
    ];
  }

  return response;
}

module.exports = {
  validateAuthorizeParams,
  validateClientCredentials,
  validatePkce,
  buildIdToken,
  buildTokenResponse,
};
