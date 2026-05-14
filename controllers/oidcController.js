/**
 * controllers/oidcController.js
 * ─────────────────────────────
 * Handles the OIDC discovery and JWKS endpoints.
 */

const oidcService = require('../services/oidcService');

/** GET /.well-known/openid-configuration */
function discovery(_req, res) {
  res.json(oidcService.getDiscoveryDocument());
}

/** GET /.well-known/smart-configuration
 *  This is the endpoint Ocean (and any SMART App) fetches to find the
 *  issuer, authorization_endpoint, token_endpoint, and SMART capabilities.
 *  The "SMART launch issuer is missing" error means this endpoint was absent.
 */
function smartConfig(_req, res) {
  res.json(oidcService.getSmartConfiguration());
}

/** GET /jwks */
function jwks(_req, res) {
  res.json(oidcService.getJwks());
}

module.exports = { discovery, smartConfig, jwks };
