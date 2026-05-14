/**
 * app.js
 * ──────
 * Creates and configures the Express application.
 * The actual listening is done in server.js so the app
 * can also be imported for testing without starting a server.
 */

const express = require('express');
const session = require('express-session');
const config = require('./config');

// ── Route modules ────────────────────────────────────
const oidcRoutes = require('./routes/oidcRoutes');
const authRoutes = require('./routes/authRoutes');
const fhirRoutes = require('./routes/fhirRoutes');
const uiRoutes = require('./routes/uiRoutes');
const referralRoutes = require('./routes/referralRoutes');

// ── Middleware ────────────────────────────────────────
const errorHandler = require('./middleware/errorHandler');

const app = express();

// ── CORS ─────────────────────────────────────────────
// Ocean (test.cognisantmd.com / ocean.cognisantmd.com) fetches FHIR
// resources directly from the browser, so we must respond to preflight.
app.use((req, res, next) => {
  const allowed = [
    'https://test.cognisantmd.com',
    'https://ocean.cognisantmd.com',
  ];
  const origin = req.headers.origin || '';
  if (allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// ── Built-in middleware ──────────────────────────────
app.use(express.json({ type: ['application/json', 'application/fhir+json'], limit: '10mb' })); // FHIR bundles can be large
app.use(express.urlencoded({ extended: true }));

// ── Sessions (for dashboard login) ──────────────────
app.use(session({
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, httpOnly: true, maxAge: 8 * 60 * 60 * 1000 }, // 8 hours
}));

// ── Simple request logger (helpful while developing) ─
app.use((req, _res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

// ── Root / health ────────────────────────────────────
app.get('/', (_req, res) => {
  res.redirect('/login');
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Mount route groups ───────────────────────────────
app.use(oidcRoutes);
app.use(authRoutes);
app.use(fhirRoutes);
app.use(uiRoutes);
app.use(referralRoutes);

// ── 404 catch-all ────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// ── Global error handler (must be last) ──────────────
app.use(errorHandler);

module.exports = app;
