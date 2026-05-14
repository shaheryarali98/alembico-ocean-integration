/**
 * server.js
 * ─────────
 * Entry point – loads environment variables, then starts the Express server.
 * Listens on the PORT from .env (default 80 for production).
 */

// Load .env BEFORE anything else reads process.env
require('dotenv').config();

const app = require('./app');
const config = require('./config');

const port = parseInt(process.env.PORT, 10) || 3000;

app.listen(port, '0.0.0.0', () => {
  console.log('──────────────────────────────────────────────');
  console.log(' Alembico ↔ OceanMD Integration Server');
  console.log(`  Local:   http://localhost:${port}`);
  console.log(`  Network: http://0.0.0.0:${port}`);
  console.log(`  Base:    ${config.baseUrl}`);
  console.log('──────────────────────────────────────────────');
});
