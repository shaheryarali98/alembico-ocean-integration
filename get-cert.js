/**
 * get-cert.js
 * ────────────
 * Standalone script to get a Let's Encrypt SSL certificate.
 * Must be run as Administrator (needs port 80).
 *
 * Usage:  node get-cert.js
 *
 * Starts a temporary HTTP server on port 80 to handle the ACME challenge,
 * then saves the cert PEM files to C:\alembico\certs\.
 */

const acme   = require('acme-client');
const http   = require('http');
const fs     = require('fs');
const path   = require('path');

const DOMAIN   = 'dev.alembico.com';
const CERT_DIR = 'C:\\alembico\\certs';
const EMAIL    = 'admin@alembico.com';
const LOG_FILE = 'C:\\alembico\\ocean-integration\\acme-log.txt';

// Log to both console and file
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n');
}

(async () => {
  fs.writeFileSync(LOG_FILE, ''); // clear log
  log(`ACME certificate request for ${DOMAIN}`);

  // Ensure cert directory exists
  fs.mkdirSync(CERT_DIR, { recursive: true });

  // ─── Challenge store (token → response) ───
  const challengeStore = {};

  // ─── Temporary HTTP server on port 80 for challenge ───
  const server = http.createServer((req, res) => {
    const prefix = '/.well-known/acme-challenge/';
    if (req.url.startsWith(prefix)) {
      const token = req.url.slice(prefix.length);
      const keyAuth = challengeStore[token];
      if (keyAuth) {
        log(`Served challenge for token ${token.substring(0, 12)}...`);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(keyAuth);
        return;
      }
    }
    log(`404 for ${req.url}`);
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve, reject) => {
    server.listen(80, '0.0.0.0', () => {
      log('HTTP server listening on port 80');
      resolve();
    });
    server.on('error', (err) => {
      log(`Server error: ${err.code} - ${err.message}`);
      reject(err);
    });
  });

  try {
    // ─── Create ACME client ───
    log('Creating ACME client (production)...');
    const accountKey = await acme.crypto.createPrivateKey();
    const client = new acme.Client({
      directoryUrl: acme.directory.letsencrypt.production,
      accountKey,
    });

    log('Registering account...');
    await client.createAccount({
      termsOfServiceAgreed: true,
      contact: [`mailto:${EMAIL}`],
    });
    log('Account registered');

    // ─── Create CSR ───
    log('Generating CSR...');
    const [key, csr] = await acme.crypto.createCsr({ commonName: DOMAIN });
    log('CSR generated');

    // ─── Request certificate ───
    log('Requesting certificate (client.auto)...');
    const cert = await client.auto({
      csr,
      email: EMAIL,
      termsOfServiceAgreed: true,
      challengeCreateFn: async (authz, challenge, keyAuthorization) => {
        log(`challengeCreateFn: type=${challenge.type} token=${challenge.token.substring(0, 12)}...`);
        if (challenge.type === 'http-01') {
          challengeStore[challenge.token] = keyAuthorization;
          log('Challenge stored, waiting for validation...');
        }
      },
      challengeRemoveFn: async (authz, challenge) => {
        log(`challengeRemoveFn: token=${challenge.token.substring(0, 12)}...`);
        delete challengeStore[challenge.token];
      },
      challengePriority: ['http-01'],
    });

    log('Certificate obtained!');

    // ─── Save PEM files ───
    const certPath = path.join(CERT_DIR, `${DOMAIN}-chain.pem`);
    const keyPath  = path.join(CERT_DIR, `${DOMAIN}-key.pem`);

    fs.writeFileSync(certPath, cert);
    fs.writeFileSync(keyPath, key.toString());

    log(`cert -> ${certPath}`);
    log(`key  -> ${keyPath}`);
    log('Done! You can now start the server with: node server.js');

  } finally {
    server.close();
  }
})().catch(err => {
  log(`FATAL: ${err.message || err}`);
  if (err.stack) log(err.stack);
  process.exit(1);
});
