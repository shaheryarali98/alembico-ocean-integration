/**
 * services/oidcService.js
 * ───────────────────────
 * Builds the OpenID-Connect discovery document and a placeholder JWKS.
 * These will be replaced with real keys once we set up JWT signing.
 */

const config = require('../config');
const keyService = require('./keyService');

/**
 * Returns a minimal OIDC discovery document.
 * Ocean (or any SMART client) will fetch this from
 *   GET /.well-known/openid-configuration
 */
function getDiscoveryDocument() {
  const base = config.baseUrl;

  return {
    issuer: `${base}/fhir`,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    jwks_uri: `${base}/jwks`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: [
      'openid',
      'profile',
      'launch',
      'patient/*.read',
      'user/*.read',
    ],
  };
}

/**
 * Returns the SMART App Launch discovery document.
 * Ocean fetches this from GET /.well-known/smart-configuration
 * to find out where to send the user for login and to get tokens.
 *
 * The "issuer" field here is the one Ocean reports as missing when
 * this endpoint does not exist.
 *
 * SMART App Launch Framework spec:
 *   https://hl7.org/fhir/smart-app-launch/conformance.html
 */
function getSmartConfiguration() {
  const base = config.baseUrl;

  return {
    // issuer must match the FHIR base URL that Ocean sends as the iss parameter
    // Ocean launches with iss=<baseUrl>/fhir, so issuer must be <baseUrl>/fhir
    issuer: `${base}/fhir`,

    // Where Ocean redirects the user to log in
    authorization_endpoint: `${base}/authorize`,

    // Where Ocean exchanges an auth code for tokens
    token_endpoint: `${base}/token`,

    // Our public keys (used to verify tokens Ocean receives)
    jwks_uri: `${base}/jwks`,

    // Auth methods Ocean can use when calling the token endpoint
    token_endpoint_auth_methods_supported: [
      'client_secret_basic',
      'client_secret_post',
    ],

    // PKCE – required by SMART v2
    code_challenge_methods_supported: ['S256'],

    grant_types_supported: ['authorization_code', 'refresh_token'],
    response_types_supported: ['code'],

    scopes_supported: [
      'openid',
      'profile',
      'launch',
      'launch/patient',
      'patient/*.read',
      'user/*.read',
      'offline_access',
    ],

    // Advertise which SMART capabilities this server supports.
    // Ocean checks this list to decide what launch flows to attempt.
    capabilities: [
      'launch-ehr',           // EHR initiates the launch (Alembico opens Ocean)
      'launch-standalone',    // Ocean can also launch without an EHR context
      'client-public',
      'client-confidential-symmetric', // enables client_secret auth
      'context-ehr-patient',  // server will pass patient context
      'context-ehr-encounter',// server will pass encounter context
      'context-banner',
      'sso-openid-connect',
      'permission-patient',
      'permission-user',
      'permission-offline',
      'operation-patient-everything', // server supports GET /fhir/Patient/:id/$everything
    ],
  };
}

/**
 * Returns the real JWKS from the RSA public key.
 */
function getJwks() {
  return keyService.getJwks();
}

module.exports = { getDiscoveryDocument, getSmartConfiguration, getJwks };
