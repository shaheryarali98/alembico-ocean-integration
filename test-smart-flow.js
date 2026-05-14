/**
 * test-smart-flow.js
 * ──────────────────
 * Simulates the complete SMART on FHIR launch flow locally.
 * Run: node test-smart-flow.js
 *
 * This tests every step that Ocean would perform:
 *   1. Fetch .well-known/smart-configuration
 *   2. Fetch JWKS
 *   3. GET /authorize → receive auth code
 *   4. POST /token with auth code → receive access_token + id_token
 *   5. GET /fhir/Patient/{id} → receive Patient resource
 *   6. GET /fhir/Patient/{id}/$everything → receive Bundle
 *   7. POST /fhir/$process-messages → send referral webhook
 *   8. GET /api/referrals → verify referral tracked
 *   9. GET /api/notifications → verify notifications generated
 */

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { URL, URLSearchParams } = require('url');

const BASE = process.argv[2] || 'http://localhost';
const CLIENT_ID = 'alembico-ocean-client';
const CLIENT_SECRET = '098dc1c2da15544d3ac3e345cbbe23ae3c9de7f2dcecf2abbc183e2958b198cb';

let passed = 0;
let failed = 0;

function get(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    mod.get(url, { headers: { Accept: 'application/json' } }, (res) => {
      // Handle redirects manually
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve({ statusCode: res.statusCode, headers: res.headers, body: null, redirect: res.headers.location });
      }
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: JSON.parse(data), headers: res.headers }); }
        catch { resolve({ statusCode: res.statusCode, body: data, headers: res.headers }); }
      });
    }).on('error', reject);
  });
}

function post(url, body, authHeader) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    const contentType = typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json';
    const headers = { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(payload) };
    if (authHeader) headers['Authorization'] = authHeader;
    const req = mod.request({ hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method: 'POST', headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ statusCode: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function check(name, condition) {
  if (condition) { console.log(`  ✅ ${name}`); passed++; }
  else { console.log(`  ❌ ${name}`); failed++; }
}

async function run() {
  console.log(`\n🔬 Testing SMART on FHIR Flow against: ${BASE}\n`);

  // ── Step 1: SMART Configuration ──
  console.log('── Step 1: SMART Configuration ──');
  const smart = await get(`${BASE}/.well-known/smart-configuration`);
  check('Returns 200', smart.statusCode === 200);
  check('Has authorization_endpoint', !!smart.body?.authorization_endpoint);
  check('Has token_endpoint', !!smart.body?.token_endpoint);
  check('Has jwks_uri', !!smart.body?.jwks_uri);
  check('Supports launch scope', smart.body?.scopes_supported?.includes('launch'));

  // ── Step 2: JWKS ──
  console.log('\n── Step 2: JWKS Endpoint ──');
  const jwks = await get(`${BASE}/jwks`);
  check('Returns 200', jwks.statusCode === 200);
  check('Has keys array', Array.isArray(jwks.body?.keys));
  check('Key is RSA', jwks.body?.keys?.[0]?.kty === 'RSA');
  check('Key has kid', !!jwks.body?.keys?.[0]?.kid);
  check('Key algorithm is RS256', jwks.body?.keys?.[0]?.alg === 'RS256');

  // ── Step 3: OpenID Configuration ──
  console.log('\n── Step 3: OpenID Configuration ──');
  const oidc = await get(`${BASE}/.well-known/openid-configuration`);
  check('Returns 200', oidc.statusCode === 200);
  check('Has issuer', !!oidc.body?.issuer);
  check('Has jwks_uri', !!oidc.body?.jwks_uri);

  // ── Step 4: Authorize ──
  console.log('\n── Step 4: Authorization Endpoint ──');
  const state = crypto.randomUUID();
  const authUrl = `${BASE}/authorize?response_type=code&client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent('https://test.cognisantmd.com/callback')}&scope=openid%20profile%20launch%20patient/*.read&state=${state}&aud=${encodeURIComponent(BASE + '/fhir')}`;
  const auth = await get(authUrl);
  check('Returns 302 redirect', auth.statusCode === 302);
  check('Redirect has code parameter', auth.redirect?.includes('code='));
  check('Redirect preserves state', auth.redirect?.includes(`state=${state}`));

  // Extract auth code
  const redirectUrl = new URL(auth.redirect);
  const code = redirectUrl.searchParams.get('code');
  check('Auth code is non-empty', !!code && code.length > 10);

  // ── Step 5: Token Exchange ──
  console.log('\n── Step 5: Token Exchange ──');
  const basicAuth = 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const tokenBody = `grant_type=authorization_code&code=${code}&redirect_uri=${encodeURIComponent('https://test.cognisantmd.com/callback')}`;
  const token = await post(`${BASE}/token`, tokenBody, basicAuth);
  check('Returns 200', token.statusCode === 200);
  check('Has access_token', !!token.body?.access_token);
  check('Has id_token (JWT)', !!token.body?.id_token);
  check('Has token_type Bearer', token.body?.token_type === 'Bearer');
  check('Has patient ID', !!token.body?.patient);
  check('Has scope', !!token.body?.scope);

  // Decode id_token
  if (token.body?.id_token) {
    const parts = token.body.id_token.split('.');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    check('JWT alg is RS256', header.alg === 'RS256');
    check('JWT has sub (user ID)', !!payload.sub);
    check('JWT has iss (issuer)', !!payload.iss);
    check('JWT has exp (expiry)', !!payload.exp);
    check('JWT has fhirUser', !!payload.fhirUser);
    console.log(`    └─ sub: ${payload.sub}, iss: ${payload.iss}`);
  }

  // ── Step 6: Patient Read ──
  console.log('\n── Step 6: FHIR Patient Read ──');
  const patientId = token.body?.patient || 'patient-1';
  const patient = await get(`${BASE}/fhir/Patient/${patientId}`);
  check('Returns 200', patient.statusCode === 200);
  check('resourceType is Patient', patient.body?.resourceType === 'Patient');
  check('Has name', !!patient.body?.name?.length);
  check('Has identifier (HCN)', patient.body?.identifier?.some(i => i.type?.coding?.some(c => c.code === 'JHN')));
  check('Has birthDate', !!patient.body?.birthDate);
  check('Has gender', !!patient.body?.gender);
  check('Has address', !!patient.body?.address?.length);

  // ── Step 7: Patient $everything ──
  console.log('\n── Step 7: Patient $everything ──');
  const everything = await get(`${BASE}/fhir/Patient/${patientId}/$everything`);
  check('Returns 200', everything.statusCode === 200);
  check('resourceType is Bundle', everything.body?.resourceType === 'Bundle');
  const resourceTypes = (everything.body?.entry || []).map(e => e.resource?.resourceType);
  check('Bundle has Patient', resourceTypes.includes('Patient'));
  check('Bundle has Condition', resourceTypes.includes('Condition'));
  check('Bundle has MedicationStatement', resourceTypes.includes('MedicationStatement'));
  check('Bundle has AllergyIntolerance', resourceTypes.includes('AllergyIntolerance'));
  console.log(`    └─ Resources in bundle: ${[...new Set(resourceTypes)].join(', ')}`);

  // ── Step 8: FHIR Capability Statement ──
  console.log('\n── Step 8: FHIR Capability Statement ──');
  const cap = await get(`${BASE}/fhir/metadata`);
  check('Returns 200', cap.statusCode === 200);
  check('resourceType is CapabilityStatement', cap.body?.resourceType === 'CapabilityStatement');

  // ── Step 9: Referral Webhook ──
  console.log('\n── Step 9: Referral Webhook ($process-messages) ──');
  const referralBundle = {
    resourceType: 'Bundle',
    type: 'message',
    entry: [
      { resource: { resourceType: 'MessageHeader', eventCoding: { code: 'add-service-request' }, extension: [{ url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-id-message-header', valueString: 'test-ref-flow-001' }] } },
      { resource: { resourceType: 'ServiceRequest', id: 'test-ref-flow-001', status: 'active', priority: 'urgent', authoredOn: '2026-04-09', orderDetail: [{ coding: [{ display: 'Cardiology Consult' }] }] } },
      { resource: { resourceType: 'Patient', id: 'pt-flow-test', name: [{ given: ['Jane'], family: 'Doe' }] } },
      { resource: { resourceType: 'Practitioner', name: [{ given: ['Dr. Sarah'], family: 'Jones' }] } }
    ]
  };
  const webhook = await post(`${BASE}/fhir/$process-messages`, referralBundle);
  check('Returns 200', webhook.statusCode === 200);
  check('Acknowledges event', webhook.body?.eventCode === 'add-service-request');
  check('Returns referral ID', webhook.body?.referralId === 'test-ref-flow-001');

  // ── Step 10: Referral Tracking API ──
  console.log('\n── Step 10: Referral Tracking API ──');
  const referrals = await get(`${BASE}/api/referrals`);
  check('Returns 200', referrals.statusCode === 200);
  check('Is an array', Array.isArray(referrals.body));
  const ourReferral = referrals.body?.find(r => r.id === 'test-ref-flow-001');
  check('Our test referral exists', !!ourReferral);
  check('Referral has patient name', !!ourReferral?.patientName);
  check('Referral has category', !!ourReferral?.category);

  // ── Step 11: Notifications API ──
  console.log('\n── Step 11: Notifications API ──');
  const notifs = await get(`${BASE}/api/notifications`);
  check('Returns 200', notifs.statusCode === 200);
  check('Is an array', Array.isArray(notifs.body));
  check('Has new_referral notification', notifs.body?.some(n => n.type === 'new_referral' || n.TYPE === 'new_referral'));

  // ── Step 12: Dashboard ──
  console.log('\n── Step 12: Dashboard UI ──');
  const dashboard = await get(`${BASE}/dashboard`);
  check('Returns 200', dashboard.statusCode === 200);
  check('Contains HTML', typeof dashboard.body === 'string' && dashboard.body.includes('<html'));
  check('Contains Ocean launch links', typeof dashboard.body === 'string' && dashboard.body.includes('cognisantmd.com'));

  // ── Summary ──
  console.log(`\n${'═'.repeat(50)}`);
  console.log(`  RESULTS: ${passed} passed, ${failed} failed, ${passed + failed} total`);
  console.log(`${'═'.repeat(50)}`);

  if (failed === 0) {
    console.log('\n  🎉 ALL TESTS PASSED! Your SMART on FHIR server is fully functional.');
    console.log('  The only remaining step is getting Ocean to allowlist your issuer URL.\n');
  } else {
    console.log(`\n  ⚠️  ${failed} test(s) failed. Check the output above.\n`);
  }

  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Test failed with error:', err.message);
  process.exit(1);
});
