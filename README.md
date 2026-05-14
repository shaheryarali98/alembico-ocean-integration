# Alembico ↔ OceanMD Integration Server

Minimal Node.js / Express backend that will support **SMART on FHIR SSO**, FHIR patient context, and future referral / facility integration between **Alembico** and **OceanMD**.

> **Status:** starter project with placeholder endpoints — no real OAuth or database yet.

---

## Prerequisites

| Tool | Version |
|------|---------|
| Node.js | 18 + (LTS recommended) |
| npm | comes with Node.js |

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy the example env file (already done if you cloned this repo)
copy .env.example .env        # Windows
# cp .env.example .env        # macOS / Linux

# 3. Start the server
npm start

# — OR — start in watch mode (auto-restarts on file changes, Node 18.11+)
npm run dev
```

The server will start on **http://localhost:3000** by default.

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP port |
| `BASE_URL` | `https://dev.alembico.com` | Public base URL used in OIDC / FHIR responses |
| `OCEAN_SITE_NUMBER` | `9723` | OceanMD site number |
| `JWT_SECRET` | `change-me-to-a-real-secret` | Secret for JWT signing (placeholder) |
| `CLIENT_ID` | `alembico-ocean-client` | OAuth client ID (placeholder) |

---

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Health-check — confirms the server is running |
| `GET` | `/health` | Returns `{ "status": "ok" }` |
| `GET` | `/.well-known/openid-configuration` | OIDC discovery document (placeholder) |
| `GET` | `/jwks` | JSON Web Key Set (placeholder) |
| `GET` | `/authorize` | OAuth authorize endpoint — validates query params, returns placeholder |
| `POST` | `/token` | OAuth token endpoint — returns a placeholder bearer token |
| `GET` | `/fhir/metadata` | FHIR CapabilityStatement (R4) |
| `GET` | `/fhir/Patient/:id` | Returns a sample FHIR Patient resource |

---

## Test URLs (open in browser)

After running `npm start`, try these links:

```
http://localhost:3000/
http://localhost:3000/health
http://localhost:3000/.well-known/openid-configuration
http://localhost:3000/jwks
http://localhost:3000/authorize?response_type=code&client_id=test&redirect_uri=http://localhost&scope=openid
http://localhost:3000/fhir/metadata
http://localhost:3000/fhir/Patient/12345
```

---

## Folder Structure

```
ocean-integration/
├── config/
│   └── index.js            # Centralised env-var config
├── controllers/
│   ├── authController.js   # /authorize & /token handlers
│   ├── fhirController.js   # /fhir/* handlers
│   └── oidcController.js   # OIDC discovery & JWKS handlers
├── middleware/
│   └── errorHandler.js     # Global error handler
├── routes/
│   ├── authRoutes.js       # Auth route definitions
│   ├── fhirRoutes.js       # FHIR route definitions
│   └── oidcRoutes.js       # OIDC route definitions
├── services/
│   ├── authService.js      # Auth business logic
│   ├── fhirService.js      # FHIR resource builders
│   └── oidcService.js      # OIDC document builders
├── .env                    # Local environment (git-ignored)
├── .env.example            # Template for environment variables
├── .gitignore
├── app.js                  # Express app setup
├── package.json
├── README.md
└── server.js               # Entry point — starts the server
```

---

## Next Steps

- [ ] Generate real RSA key pair and serve via `/jwks`
- [ ] Implement SMART on FHIR launch + authorization code flow
- [ ] Connect to a patient data source for `/fhir/Patient/:id`
- [ ] Add OceanMD eReferral / facility endpoints
- [ ] Add request validation middleware (e.g. with Joi or Zod)
