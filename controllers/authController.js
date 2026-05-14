/**
 * controllers/authController.js
 * ─────────────────────────────
 * Real OAuth 2.0 Authorization Code flow for SMART on FHIR.
 *
 * Flow:
 * 1. Ocean redirects user to GET /authorize with params
 * 2. We auto-approve (since this is an EHR-launched SSO) and redirect back
 *    to Ocean's redirect_uri with an authorization code
 * 3. Ocean calls POST /token to exchange the code for access_token + id_token
 */

const authService = require('../services/authService');
const store = require('../stores/authStore');
const config = require('../config');

/** GET /authorize
 *  SMART on FHIR authorization endpoint.
 *  For EHR launch, we auto-approve and redirect with a code.
 */
function authorize(req, res) {
  const result = authService.validateAuthorizeParams(req.query);

  if (!result.valid) {
    if (result.missing) {
      return res.status(400).json({
        error: 'invalid_request',
        message: `Missing required query parameters: ${result.missing.join(', ')}`,
      });
    }
    return res.status(400).json({ error: result.error });
  }

  const {
    redirect_uri,
    scope,
    state,
    launch,
    code_challenge,
    code_challenge_method,
    nonce,
  } = req.query;

  // Determine patient context from session (set when user selects a patient on dashboard)
  const patientId = req.session.currentPatient || 'patient-1';
  const userId = 'alembico-user-1'; // will be the logged-in Alembico practitioner

  // Create an authorization code
  const code = store.createAuthCode({
    clientId: config.clientId,
    redirectUri: redirect_uri,
    scope: scope,
    patientId: patientId,
    userId: userId,
    nonce: nonce || null,
    launch: launch || null,
    codeChallenge: code_challenge || null,
    codeChallengeMethod: code_challenge_method || null,
  });

  // Build redirect URL back to Ocean with the auth code
  const redirectUrl = new URL(redirect_uri);
  redirectUrl.searchParams.set('code', code);
  if (state) redirectUrl.searchParams.set('state', state);

  console.log(`[AUTH] Issuing code for patient=${patientId}, redirecting to ${redirect_uri}`);
  res.redirect(redirectUrl.toString());
}

/** POST /token
 *  OAuth 2.0 token endpoint – exchanges auth code for tokens.
 */
function token(req, res) {
  const grantType = req.body.grant_type;

  if (grantType !== 'authorization_code') {
    return res.status(400).json({
      error: 'unsupported_grant_type',
      error_description: `Grant type '${grantType}' is not supported. Use 'authorization_code'.`,
    });
  }

  // Validate client credentials
  const clientResult = authService.validateClientCredentials(req);
  if (!clientResult.valid) {
    return res.status(401).json({ error: clientResult.error });
  }

  // Consume the authorization code
  const code = req.body.code;
  const authData = store.consumeAuthCode(code);
  if (!authData) {
    return res.status(400).json({
      error: 'invalid_grant',
      error_description: 'Authorization code is invalid or expired.',
    });
  }

  // Validate redirect_uri matches
  if (req.body.redirect_uri && req.body.redirect_uri !== authData.redirectUri) {
    return res.status(400).json({
      error: 'invalid_grant',
      error_description: 'redirect_uri does not match.',
    });
  }

  // Validate PKCE if code_challenge was used
  if (authData.codeChallenge) {
    const pkceValid = authService.validatePkce(
      req.body.code_verifier,
      authData.codeChallenge,
      authData.codeChallengeMethod || 'S256'
    );
    if (!pkceValid) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'PKCE code_verifier validation failed.',
      });
    }
  }

  // Include a draft ServiceRequest so Ocean pre-fills the referral form
  const serviceRequestId = `draft-sr-${authData.patientId}`;

  // Build the real token response
  const tokenResponse = authService.buildTokenResponse({
    authData,
    serviceRequestId,
  });

  console.log(`[TOKEN] Issued tokens for patient=${authData.patientId}, user=${authData.userId}`);
  res.json(tokenResponse);
}

module.exports = { authorize, token };
