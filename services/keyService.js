/**
 * services/keyService.js
 * ──────────────────────
 * Loads RSA key pair from disk and provides helpers for JWT signing
 * and JWKS (JSON Web Key Set) generation.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEYS_DIR = path.join(__dirname, '..', 'keys');

// Load keys once at startup
const privateKeyPem = fs.readFileSync(path.join(KEYS_DIR, 'private.pem'), 'utf8');
const publicKeyPem = fs.readFileSync(path.join(KEYS_DIR, 'public.pem'), 'utf8');

const KID = 'alembico-key-1';

/**
 * Extracts the RSA public key components (n, e) for JWKS.
 */
function getJwks() {
  const pubKey = crypto.createPublicKey(publicKeyPem);
  const jwk = pubKey.export({ format: 'jwk' });

  return {
    keys: [
      {
        kty: 'RSA',
        kid: KID,
        use: 'sig',
        alg: 'RS256',
        n: jwk.n,
        e: jwk.e,
      },
    ],
  };
}

module.exports = {
  privateKeyPem,
  publicKeyPem,
  KID,
  getJwks,
};
