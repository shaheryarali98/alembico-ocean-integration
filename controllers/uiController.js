/**
 * controllers/uiController.js
 * ───────────────────────────
 * Serves the Alembico UI pages:
 * - Login page
 * - Dashboard with "Refer Using Ocean" button
 * - Referral tracking dashboard
 * - Notification center
 * - Referral detail page
 * - Specialists/services directory
 */

const config = require('../config');
const store = require('../stores/authStore');
const fhirService = require('../services/fhirService');
const oceanService = require('../services/oceanService');
const crypto = require('crypto');

/** Constant-time string comparison to prevent timing attacks */
function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * GET /login
 */
function loginPage(req, res) {
  const error = req.query.error ? 'Invalid username or password.' : '';
  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Alembico - Login</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); min-height: 100vh; display: flex; align-items: center; justify-content: center; }
    .login-card { background: white; border-radius: 12px; padding: 40px; width: 400px; box-shadow: 0 20px 60px rgba(0,0,0,0.3); }
    .login-card h1 { font-size: 28px; color: #1a73e8; margin-bottom: 6px; }
    .login-card p.sub { color: #888; font-size: 14px; margin-bottom: 24px; }
    .form-group { margin-bottom: 16px; }
    .form-group label { display: block; font-size: 14px; font-weight: 500; color: #333; margin-bottom: 6px; }
    .form-group input { width: 100%; padding: 12px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; }
    .form-group input:focus { outline: none; border-color: #1a73e8; box-shadow: 0 0 0 3px rgba(26,115,232,0.1); }
    .btn { width: 100%; padding: 12px; background: linear-gradient(135deg, #1a73e8 0%, #0d47a1 100%); color: white; border: none; border-radius: 6px; font-size: 16px; font-weight: 500; cursor: pointer; margin-top: 8px; }
    .btn:hover { opacity: 0.95; }
    .error { background: #fce4ec; color: #c62828; padding: 10px 14px; border-radius: 6px; font-size: 13px; margin-bottom: 16px; }
    .footer { text-align: center; margin-top: 20px; font-size: 12px; color: #aaa; }
  </style>
</head>
<body>
  <div class="login-card">
    <h1>Alembico</h1>
    <p class="sub">Ocean Integration Portal</p>
    ${error ? `<div class="error">${error}</div>` : ''}
    <form method="POST" action="/login">
      <div class="form-group">
        <label for="username">Username</label>
        <input type="text" id="username" name="username" required autocomplete="username" autofocus>
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input type="password" id="password" name="password" required autocomplete="current-password">
      </div>
      <button type="submit" class="btn">Sign In</button>
    </form>
    <div class="footer">Alembico &times; OceanMD SMART on FHIR Integration</div>
  </div>
</body>
</html>`);
}

/**
 * POST /login
 */
function loginSubmit(req, res) {
  const { username, password } = req.body;
  if (safeCompare(username || '', config.adminUser) && safeCompare(password || '', config.adminPass)) {
    req.session.authenticated = true;
    req.session.user = username;
    return res.redirect('/dashboard');
  }
  res.redirect('/login?error=1');
}

/**
 * GET /logout
 */
function logout(req, res) {
  req.session.destroy(() => res.redirect('/login'));
}

/** Middleware to protect routes */
function requireAuth(req, res, next) {
  if (req.session && req.session.authenticated) return next();
  res.redirect('/login');
}

/**
 * GET /dashboard
 * Main Alembico page with patient context and "Refer Using Ocean" link.
 * Ocean opens as a NEW BROWSER TAB (not iframe) per Ocean docs.
 */
function dashboard(req, res) {
  const baseUrl = config.baseUrl;
  const siteNum = config.oceanSiteNumber;
  // Ocean test environment
  const oceanBase = 'https://test.cognisantmd.com';

  // SMART launch URL: Ocean uses this to initiate the SMART flow
  // iss = our FHIR server base URL
  const iss = encodeURIComponent(`${baseUrl}/fhir`);

  // Site encryption key param (pre-authorizes browser, skips encryption prompt)
  const encKey = config.oceanEncryptionKey ? `&siteEncryptionKey=${encodeURIComponent(config.oceanEncryptionKey)}` : '';

  // Different Ocean launch actions
  const launchActions = {
    viewMap: `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=viewMap${encKey}`,
    referDirect: `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=referDirect${encKey}&resource=`,
    searchHealthMap: `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=searchHealthMap${encKey}&resource=`,
    viewHealthServices: `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=viewHealthServices${encKey}&resource=`,
    portal: `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=portal${encKey}`,
    debug: `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=debug${encKey}`,
  };

  // Get referrals and notifications for the dashboard
  const referrals = store.getAllReferrals();
  const notifications = store.getNotifications(10);

  // Patient data
  const patients = fhirService.listPatients();
  const currentPatientId = req.session.currentPatient || 'patient-1';
  const currentPatient = patients.find((p) => p.id === currentPatientId) || patients[0];
  const physicianViewConfigured = Boolean(config.physicianAppUrl);

  const statusColors = {
    ordered:                  '#f57c00',
    active:                   '#f57c00',
    accepted:                 '#2e7d32',
    scheduled:                '#1565c0',
    'no-show':                '#6a1b9a',
    'patient-not-responding': '#b71c1c',
    rejected:                 '#c62828',
    cancelled:                '#616161',
    completed:                '#1b5e20',
    archived:                 '#37474f',
  };
  const statusLabels = {
    ordered:                  'Refer Generated',
    active:                   'Refer Generated',
    accepted:                 'Refer Accepted',
    scheduled:                'Scheduled',
    'no-show':                'Patient No Show',
    'patient-not-responding': 'Patient Not Responding',
    rejected:                 'Refer Rejected',
    cancelled:                'Cancelled',
    completed:                'Referral Completed',
    archived:                 'Lifecycle Complete',
  };

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Alembico - Ocean Integration</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f5f7fa; color: #333; }
    .header { background: linear-gradient(135deg, #1a73e8 0%, #0d47a1 100%); color: white; padding: 20px 40px; display: flex; justify-content: space-between; align-items: center; }
    .header h1 { font-size: 24px; font-weight: 600; }
    .header .nav a { color: white; text-decoration: none; margin-left: 20px; opacity: 0.9; }
    .header .nav a:hover { opacity: 1; text-decoration: underline; }
    .container { max-width: 1200px; margin: 30px auto; padding: 0 20px; }
    .patient-banner { background: white; border-radius: 8px; padding: 20px; margin-bottom: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); display: flex; justify-content: space-between; align-items: center; gap: 20px; flex-wrap: wrap; }
    .patient-info h2 { font-size: 20px; margin-bottom: 5px; }
    .patient-info p { color: #666; font-size: 14px; }
    .patient-info .badge { display: inline-block; background: #e8f5e9; color: #2e7d32; padding: 2px 8px; border-radius: 12px; font-size: 12px; margin-left: 8px; }
    .patient-selector { display: flex; gap: 10px; align-items: center; }
    .patient-selector label { font-size: 13px; color: #666; white-space: nowrap; }
    .patient-selector select { padding: 8px 12px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px; }
    .patient-selector button { padding: 8px 16px; background: #1a73e8; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; }
    .patient-selector button:hover { background: #1557b0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
    .card { background: white; border-radius: 8px; padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
    .card h3 { font-size: 16px; margin-bottom: 16px; color: #1a73e8; border-bottom: 2px solid #e8f0fe; padding-bottom: 8px; }
    .ocean-btn { display: inline-block; padding: 12px 24px; background: #1a73e8; color: white; text-decoration: none; border-radius: 6px; font-weight: 500; margin: 4px; transition: background 0.2s; }
    .ocean-btn:hover { background: #1557b0; }
    .ocean-btn.secondary { background: #5f6368; }
    .ocean-btn.secondary:hover { background: #3c4043; }
    .ocean-btn.green { background: #0d652d; }
    .ocean-btn.green:hover { background: #0a4d22; }
    .referral-list { list-style: none; }
    .referral-list li { padding: 12px 0; border-bottom: 1px solid #f0f0f0; display: flex; justify-content: space-between; align-items: center; }
    .referral-list li:last-child { border-bottom: none; }
    .referral-list a { text-decoration: none; color: inherit; display: flex; justify-content: space-between; align-items: center; width: 100%; }
    .referral-list a:hover .ref-title { text-decoration: underline; color: #1a73e8; }
    .status { display: inline-block; padding: 3px 10px; border-radius: 12px; font-size: 12px; font-weight: 500; }
    .notif-list { list-style: none; }
    .notif-list li { padding: 10px 0; border-bottom: 1px solid #f0f0f0; font-size: 14px; }
    .notif-list li .time { color: #999; font-size: 12px; display: block; }
    .notif-list li.unread { font-weight: 600; }
    .empty { color: #999; font-style: italic; padding: 20px 0; text-align: center; }
    .actions { margin-top: 12px; }
    .info-box { background: #e8f0fe; border-left: 4px solid #1a73e8; padding: 12px 16px; border-radius: 0 4px 4px 0; margin-bottom: 16px; font-size: 14px; }
    .full-width { grid-column: 1 / -1; }
    @media (max-width: 768px) { .grid { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>Alembico</h1>
    <div class="nav">
      <a href="/dashboard">Dashboard</a>
      <a href="/specialists">Specialists</a>
      <a href="/fhir-test">FHIR Test</a>
      <a href="/api/referrals">Referrals API</a>
      <a href="/health">Health Check</a>
      <a href="/logout" style="border-left:1px solid rgba(255,255,255,0.3); padding-left:20px;">Logout</a>
    </div>
  </div>

  <div class="container">
    <!-- Patient Banner with Selector -->
    <div class="patient-banner">
      <div class="patient-info">
        <h2>${currentPatient.name} <span class="badge">Active</span></h2>
        <p>DOB: ${currentPatient.dob} &nbsp;|&nbsp; MRN: ${currentPatient.mrn} &nbsp;|&nbsp; ${currentPatient.gender === 'male' ? 'Male' : currentPatient.gender === 'female' ? 'Female' : currentPatient.gender}</p>
        <p style="margin-top:4px; font-size:13px; color:#888;">${currentPatient.phone}</p>
      </div>
      <div class="patient-selector">
        <label for="patientSelect">Switch Patient:</label>
        <select id="patientSelect">
          ${patients.map((p) => `<option value="${p.id}"${p.id === currentPatientId ? ' selected' : ''}>${p.name} (${p.mrn})</option>`).join('')}
        </select>
        <button onclick="switchPatient()">Select</button>
      </div>
    </div>

    <div class="info-box">
      <strong>Ocean Integration Active</strong> — Connected to Ocean site #${siteNum}.
      The selected patient above will be auto-filled in Ocean's referral form.
      &nbsp;<a href="/specialists" style="margin-left:8px;">Browse specialists &rarr;</a>
    </div>

    <div class="grid">
      <!-- Refer Using Ocean -->
      <div class="card">
        <h3>&#x1F4CB; Refer Using Ocean</h3>
        <p style="font-size:14px; color:#666; margin-bottom:16px;">
          Ocean will open in a new tab. Patient <strong>${currentPatient.name}</strong> will be pre-filled automatically.
        </p>
        <div class="actions">
          <a href="${launchActions.viewMap}" target="_blank" rel="noopener" class="ocean-btn green">
            &#x1F4CB; New Referral (Health Map)
          </a>
          <a href="${launchActions.portal}" target="_blank" rel="noopener" class="ocean-btn secondary">
            Ocean Portal
          </a>
          ${physicianViewConfigured
            ? `<a href="/launch/physician-view" target="_blank" rel="noopener" class="ocean-btn" style="background:#6a1b9a;">
                &#x1FA7A; Physician View
              </a>`
            : ''}
        </div>
        ${physicianViewConfigured
          ? '<p style="font-size:12px; color:#666; margin-top:8px;">Launches external physician app with a secure one-time token (no PHI in URL).</p>'
          : '<p style="font-size:12px; color:#b26a00; margin-top:8px;">Set PHYSICIAN_APP_URL in environment to enable external physician launch.</p>'}
        <div style="margin-top:14px; border-top:1px solid #f0f0f0; padding-top:14px;">
          <p style="font-size:13px; color:#666; margin-bottom:8px;">Browse Health Services by category:</p>
          <div style="display:flex; gap:8px;">
            <select id="hsCategory" style="flex:1; padding:8px 12px; border:1px solid #ddd; border-radius:4px; font-size:14px;">
              <option value="">-- Select a category --</option>
              <option value="CARDIOLOGY_SERVICES">Cardiology</option>
              <option value="DERMATOLOGY_SERVICES">Dermatology</option>
              <option value="ENDOCRINOLOGY_SERVICES">Endocrinology</option>
              <option value="GASTROENTEROLOGY_SERVICES">Gastroenterology</option>
              <option value="GENERAL_SURGERY_SERVICES">General Surgery</option>
              <option value="MENTAL_HEALTH_SERVICES">Mental Health</option>
              <option value="NEUROLOGY_SERVICES">Neurology</option>
              <option value="OBSTETRICS_AND_GYNAECOLOGY_SERVICES">Obstetrics &amp; Gynaecology</option>
              <option value="ONCOLOGY_SERVICES">Oncology</option>
              <option value="OPHTHALMOLOGY_SERVICES">Ophthalmology</option>
              <option value="ORTHOPEDIC_SERVICES">Orthopedic</option>
              <option value="OTOLARYNGOLOGY_SERVICES">Otolaryngology (ENT)</option>
              <option value="PHYSIOTHERAPY_SERVICES">Physiotherapy</option>
              <option value="PSYCHIATRY_SERVICES">Psychiatry</option>
              <option value="RADIOLOGY_SERVICES">Radiology</option>
              <option value="RESPIROLOGY_SERVICES">Respirology</option>
              <option value="RHEUMATOLOGY_SERVICES">Rheumatology</option>
              <option value="UROLOGY_SERVICES">Urology</option>
            </select>
            <button onclick="var c=document.getElementById('hsCategory').value; if(c) window.open('${launchActions.viewHealthServices}'+encodeURIComponent(c),'_blank'); else alert('Please select a category.');" style="padding:8px 16px; background:#5f6368; color:white; border:none; border-radius:4px; cursor:pointer; font-size:14px;">View in Ocean</button>
          </div>
        </div>
        <div style="margin-top:14px; border-top:1px solid #f0f0f0; padding-top:14px;">
          <p style="font-size:13px; color:#666; margin-bottom:8px;">Search Health Map for a specific service:</p>
          <div style="display:flex; gap:8px;">
            <input id="hmSearch" type="text" placeholder="e.g. cardiology, physiotherapy..." style="flex:1; padding:8px 12px; border:1px solid #ddd; border-radius:4px; font-size:14px;">
            <button onclick="var q=document.getElementById('hmSearch').value; if(q) window.open('${launchActions.searchHealthMap}'+encodeURIComponent(q),'_blank');" style="padding:8px 16px; background:#1a73e8; color:white; border:none; border-radius:4px; cursor:pointer; font-size:14px;">Search Ocean</button>
          </div>
          <p style="font-size:12px; color:#666; margin-top:10px;">
            Encounter link (dev): <a href="/encounter/referral?patientId=${encodeURIComponent(currentPatientId)}" target="_blank" rel="noopener">Referral</a>
          </p>
        </div>
      </div>

      <!-- Referral Tracking -->
      <div class="card">
        <h3 style="display:flex; justify-content:space-between; align-items:center;">
          <span>&#x1F4CA; Referral Status</span>
          <a href="https://test.cognisantmd.com/ocean/portal.html#/referrals/sent" target="_blank" rel="noopener" style="font-size:12px; font-weight:400; color:#1a73e8; text-decoration:none; background:#e8f0fe; padding:3px 10px; border-radius:10px;">View in Ocean &rarr;</a>
        </h3>
        ${referrals.length === 0
          ? '<div class="empty">No referrals yet. Use "Refer Using Ocean" to create one.</div>'
          : `<ul class="referral-list">
              ${referrals.slice(-10).reverse().map((r) => {
                const color = statusColors[r.status] || '#888';
                const label = statusLabels[r.status] || r.status;
                return `<li style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <a href="/referral/${r.id}" style="flex:1;">
                    <div>
                      <span class="ref-title" style="font-weight:600;">${r.category || 'Referral'}${r.specialistName ? ' <span style=\\"color:#888;font-weight:400;font-size:12px;\\">→ ' + r.specialistName + '</span>' : ''}</span>
                      <br><span style="font-size:12px;color:#666;">${r.patientName || 'Patient'} &mdash; ${r.id.substring(0, 8)}...</span>
                    </div>
                    <span class="status" style="background:${color}20; color:${color};">${label}</span>
                  </a>
                  <a href="https://test.cognisantmd.com/site/referrals/ReferralAuthenticated.html?ref=${r.id}" target="_blank" rel="noopener" title="View in Ocean" style="color:#1a73e8; font-size:16px; text-decoration:none; flex-shrink:0;">&#x1F30A;</a>
                </li>`;
              }).join('')}
            </ul>`
        }
      </div>

      <!-- Notifications -->
      <div class="card full-width">
        <h3>&#x1F514; Notifications</h3>
        ${notifications.length === 0
          ? '<div class="empty">No notifications yet. Referral status changes will appear here.</div>'
          : `<ul class="notif-list">
              ${notifications.map((n) => `
                <li class="${n.read ? '' : 'unread'}">
                  ${n.message}
                  <span class="time">${new Date(n.timestamp).toLocaleString()}</span>
                </li>
              `).join('')}
            </ul>`
        }
      </div>
    </div>

    <!-- Quick Links -->
    <div class="card">
      <h3>&#x2699; Integration Endpoints</h3>
      <table style="width:100%; font-size:14px;">
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/fhir/metadata">/fhir/metadata</a></td><td style="color:#666;">FHIR CapabilityStatement</td></tr>
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/.well-known/smart-configuration">/.well-known/smart-configuration</a></td><td style="color:#666;">SMART discovery</td></tr>
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/.well-known/openid-configuration">/.well-known/openid-configuration</a></td><td style="color:#666;">OIDC discovery</td></tr>
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/jwks">/jwks</a></td><td style="color:#666;">JSON Web Key Set</td></tr>
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/fhir/Patient/${currentPatientId}">/fhir/Patient/${currentPatientId}</a></td><td style="color:#666;">Current patient FHIR resource</td></tr>
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/api/specialists">/api/specialists</a></td><td style="color:#666;">Specialists &amp; services JSON</td></tr>
        <tr><td style="padding:4px 0;"><code>GET</code></td><td><a href="/api/patients">/api/patients</a></td><td style="color:#666;">Patient list JSON</td></tr>
        <tr><td style="padding:4px 0;"><code>POST</code></td><td>/fhir/\\$process-messages</td><td style="color:#666;">Receive referrals from Ocean</td></tr>
      </table>
    </div>
  </div>

  <script>
    function switchPatient() {
      const patientId = document.getElementById('patientSelect').value;
      fetch('/api/select-patient', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientId }),
      })
      .then(r => r.json())
      .then(() => window.location.reload())
      .catch(e => alert('Error: ' + e.message));
    }
  </script>
</body>
</html>`;

  res.type('html').send(html);
}


/**
 * POST /api/select-patient
 * Sets the active patient in the session so the next Ocean SMART launch
 * will pre-fill Ocean's referral form with that patient's data.
 */
function selectPatient(req, res) {
  const { patientId } = req.body;
  const patients = fhirService.listPatients();
  if (!patients.find((p) => p.id === patientId)) {
    return res.status(400).json({ error: 'Unknown patient ID' });
  }
  req.session.currentPatient = patientId;
  res.json({ status: 'ok', currentPatient: patientId });
}

/**
 * GET /api/patients
 * Returns list of all patients for the patient selector.
 */
function listPatientsApi(req, res) {
  res.json({
    currentPatient: req.session.currentPatient || 'patient-1',
    patients: fhirService.listPatients(),
  });
}

/**
 * GET /referral/:id
 * Shows a detailed referral status history page.
 */
function referralDetail(req, res) {
  const referral = store.getReferral(req.params.id);
  if (!referral) {
    return res.status(404).type('html').send('<h2>Referral not found</h2><a href="/dashboard">Back</a>');
  }

  const id = req.params.id;
  const statusColors = {
    ordered:                  '#f57c00',
    active:                   '#f57c00',
    accepted:                 '#2e7d32',
    scheduled:                '#1565c0',
    'no-show':                '#6a1b9a',
    'patient-not-responding': '#b71c1c',
    rejected:                 '#c62828',
    cancelled:                '#616161',
    completed:                '#1b5e20',
    archived:                 '#37474f',
  };
  const statusLabels = {
    ordered:                  'Refer Generated',
    active:                   'Refer Generated',
    accepted:                 'Refer Accepted',
    scheduled:                'Scheduled',
    'no-show':                'Patient No Show',
    'patient-not-responding': 'Patient Not Responding',
    rejected:                 'Refer Rejected',
    cancelled:                'Cancelled',
    completed:                'Referral Completed',
    archived:                 'Lifecycle Complete',
  };
  const history = referral.statusHistory || [];

  const timelineHtml = history.length === 0
    ? '<p style="color:#999; font-style:italic;">No status history yet.</p>'
    : history.map((h, i) => `
      <div style="display:flex; gap:16px; margin-bottom:16px;">
        <div style="display:flex; flex-direction:column; align-items:center;">
          <div style="width:14px; height:14px; border-radius:50%; background:${statusColors[h.status] || '#888'}; margin-top:3px;"></div>
          ${i < history.length - 1 ? '<div style="width:2px; flex:1; background:#e0e0e0; margin:4px auto;"></div>' : ''}
        </div>
        <div style="flex:1;">
          <span style="font-weight:600; color:${statusColors[h.status] || '#333'}; text-transform:capitalize;">${statusLabels[h.status] || h.status}</span>
          ${h.note ? `<span style="color:#666; font-size:13px;"> — ${h.note}</span>` : ''}
          <div style="color:#999; font-size:12px;">${new Date(h.timestamp).toLocaleString()}</div>
        </div>
      </div>`).join('');

  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Referral Details — Alembico</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:#f5f7fa; color:#333; }
    .header { background:linear-gradient(135deg,#1a73e8 0%,#0d47a1 100%); color:white; padding:20px 40px; display:flex; justify-content:space-between; align-items:center; }
    .header h1 { font-size:20px; }
    .header a { color:white; text-decoration:none; opacity:0.9; }
    .header a:hover { opacity:1; text-decoration:underline; }
    .container { max-width:900px; margin:30px auto; padding:0 20px; }
    .card { background:white; border-radius:8px; padding:24px; box-shadow:0 1px 3px rgba(0,0,0,0.1); margin-bottom:20px; }
    .card h2 { font-size:18px; color:#1a73e8; border-bottom:2px solid #e8f0fe; padding-bottom:10px; margin-bottom:16px; }
    .meta-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    .meta-item label { font-size:12px; color:#888; text-transform:uppercase; letter-spacing:0.5px; display:block; margin-bottom:3px; }
    .meta-item span { font-size:14px; font-weight:500; }
    .badge { display:inline-block; padding:4px 12px; border-radius:12px; font-size:13px; font-weight:500; }
    .appt-box { background:#e8f5e9; border-left:4px solid #2e7d32; padding:12px 16px; border-radius:0 4px 4px 0; margin-top:12px; }
    .ocean-actions { display:flex; gap:10px; flex-wrap:wrap; margin-top:16px; padding-top:16px; border-top:1px solid #e8f0fe; }
    .ocean-link { display:inline-block; padding:8px 16px; border-radius:6px; font-size:13px; font-weight:500; text-decoration:none; }
    .ocean-link.primary { background:#1a73e8; color:white; }
    .ocean-link.primary:hover { background:#1557b0; }
    .ocean-link.secondary { background:#5f6368; color:white; }
    .ocean-link.secondary:hover { background:#3c4043; }
    .ocean-link.pdf { background:#e53935; color:white; }
    .ocean-link.pdf:hover { background:#b71c1c; }
    .ocean-link.danger { background:white; color:#c62828; border:1px solid #c62828; }
    .ocean-link.danger:hover { background:#fce4ec; cursor:pointer; }
    .notice { background:#fff8e1; border-left:4px solid #f9a825; padding:12px 16px; border-radius:0 4px 4px 0; font-size:13px; margin-bottom:16px; }
    .notice strong { color:#e65100; }
  </style>
</head>
<body>
  <div class="header">
    <h1>Referral Details</h1>
    <a href="/dashboard">&larr; Back to Dashboard</a>
  </div>
  <div class="container">

    <div class="notice">
      <strong>&#x2139;&#xFE0F; About this data:</strong>
      Alembico tracks status based on <strong>webhooks received from Ocean</strong>.
      Ocean is the authoritative source &mdash; click <strong>&ldquo;View Live Status in Ocean&rdquo;</strong> below to see what Ocean actually shows.
      If you ran test commands (run-lifecycle.js), use <strong>&ldquo;Reset to Ordered&rdquo;</strong> to clear simulated data.
    </div>

    <div class="card">
      <h2>&#x1F4CB; ${referral.category || 'Referral'}</h2>
      <div class="meta-grid">
        <div class="meta-item"><label>Referral ID</label><span style="font-size:12px; color:#555;">${id}</span></div>
        <div class="meta-item"><label>Status</label><span class="badge" style="background:${statusColors[referral.status] || '#888'}20; color:${statusColors[referral.status] || '#333'}; border:1px solid ${statusColors[referral.status] || '#888'}40;">${statusLabels[referral.status] || referral.status || 'ordered'}</span></div>
        <div class="meta-item"><label>Patient</label><span>${referral.patientName || '—'}</span></div>
        <div class="meta-item"><label>Priority</label><span style="text-transform:capitalize;">${referral.priority || 'routine'}</span></div>
        <div class="meta-item"><label>Referring Provider</label><span>${referral.requester || '—'}</span></div>
        <div class="meta-item"><label>Authored On</label><span>${referral.authoredOn ? new Date(referral.authoredOn).toLocaleDateString() : '—'}</span></div>
        ${referral.specialistName ? `<div class="meta-item"><label>Specialist / Destination</label><span>${referral.specialistName}</span></div>` : ''}
        <div class="meta-item" style="grid-column:1/-1;"><label>Reason for Referral</label><span>${referral.reason ? referral.reason.replace(/<[^>]*>/g,'').trim() : '—'}</span></div>
      </div>
      ${referral.appointmentStart ? `
      <div class="appt-box">
        <strong>Appointment Scheduled</strong> <span style="font-size:12px;color:#555;font-weight:400;">(received via Ocean webhook)</span><br>
        <span style="font-size:14px;">${new Date(referral.appointmentStart).toLocaleString()}${referral.appointmentEnd ? ' — ' + new Date(referral.appointmentEnd).toLocaleString() : ''}</span>
        ${referral.appointmentDescription ? `<br><span style="font-size:13px; color:#555;">${referral.appointmentDescription}</span>` : ''}
      </div>` : ''}
      <div class="ocean-actions">
        <a href="${referral.oceanReferralUrl || `https://test.cognisantmd.com/site/referrals/ReferralAuthenticated.html?ref=${id}`}" target="_blank" rel="noopener" class="ocean-link primary">&#x1F30A; View Live Status in Ocean</a>
        <a href="https://test.cognisantmd.com/ocean/portal.html#/referrals/sent" target="_blank" rel="noopener" class="ocean-link secondary">&#x1F4E4; Ocean Sent Referrals</a>
        ${referral.oceanLetterUrl ? `<a href="${referral.oceanLetterUrl}" target="_blank" rel="noopener" class="ocean-link pdf">&#x1F4C4; Referral Letter (PDF)</a>` : ''}
        <button onclick="resetReferral()" class="ocean-link danger">&#x21BA; Reset to Ordered</button>
      </div>
      <div style="margin-top:12px; padding:12px; background:#f5f7fa; border-radius:6px; font-size:13px;">
        <strong style="color:#555;">&#x1F517; Set Ocean URL</strong>
        <span style="color:#888; margin-left:6px;">Paste the full Ocean referral link (with accessKey) from Ocean's portal or email:</span>
        <div style="display:flex; gap:8px; margin-top:8px;">
          <input id="oceanUrlInput" type="text" placeholder="https://test.cognisantmd.com/site/referrals/ReferralAuthenticated.html?ref=...&accessKey=..."
            value="${referral.oceanReferralUrl || ''}"
            style="flex:1; padding:7px 10px; border:1px solid #ddd; border-radius:4px; font-size:12px; font-family:monospace;">
          <button onclick="saveOceanUrl()" style="padding:7px 14px; background:#1a73e8; color:white; border:none; border-radius:4px; cursor:pointer; font-size:13px; white-space:nowrap;">Save &amp; Use</button>
        </div>
        ${referral.oceanReferralUrl ? `<div style="margin-top:6px; color:#2e7d32; font-size:12px;">&#x2713; Ocean URL saved — "View Live Status in Ocean" uses this link.</div>` : '<div style="margin-top:6px; color:#999; font-size:12px;">Not set — "View Live Status in Ocean" uses ref ID only (requires active Ocean session).</div>'}
      </div>
      </div>
    </div>

    <div class="card">
      <h2>&#x23F1; Status Timeline <span style="font-size:13px; font-weight:400; color:#888;">(Alembico &mdash; based on Ocean webhooks received)</span></h2>
      ${timelineHtml}
    </div>
  </div>
  <script>
    function resetReferral() {
      if (!confirm('Reset this referral to "Ordered" status?\nThis clears all simulated/test data from Alembico. Ocean is not affected.')) return;
      fetch('/api/referrals/${id}/reset', { method: 'POST' })
        .then(r => r.json())
        .then(() => window.location.reload())
        .catch(e => alert('Error: ' + e.message));
    }    function saveOceanUrl() {
      const url = document.getElementById('oceanUrlInput').value.trim();
      if (!url) return alert('Please paste the Ocean referral URL first.');
      fetch('/api/referrals/${id}/ocean-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      })
      .then(r => r.json())
      .then(d => { if (d.status === 'saved') window.location.reload(); else alert('Error: ' + (d.error || 'Unknown')); })
      .catch(e => alert('Error: ' + e.message));
    }  </script>
</body>
</html>`);
}

/**
 * GET /specialists
 * Specialists/services directory page.
 */
async function specialistsPage(req, res) {
  const category = req.query.category || '';
  const q = req.query.q || '';
  const result = await oceanService.getHealthServices({ category, query: q });
  const specialties = oceanService.getSpecialtyList();

  const rows = result.data.map((s) => `
    <tr>
      <td><strong>${s.facility}</strong></td>
      <td style="font-size:13px;">${s.address}</td>
      <td style="font-size:13px; white-space:nowrap;">${s.phone}${s.fax ? '<br><span style="color:#888;">Fax: ' + s.fax + '</span>' : ''}</td>
      <td><span style="background:#e8f0fe; color:#1a73e8; padding:2px 8px; border-radius:10px; font-size:12px; white-space:nowrap;">${s.specialty}</span></td>
      <td style="font-size:12px;">${(s.services || []).join(', ')}</td>
      <td style="font-size:13px;">${s.specialist}</td>
      <td style="font-size:12px; text-align:center;">${s.waitTime || '—'}</td>
      <td style="text-align:center;">${s.acceptingReferrals ? '<span style="color:#2e7d32; font-weight:600;">Yes</span>' : '<span style="color:#c62828;">No</span>'}</td>
    </tr>`).join('');

  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Specialists Directory — Alembico</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:#f5f7fa; color:#333; }
    .header { background:linear-gradient(135deg,#1a73e8 0%,#0d47a1 100%); color:white; padding:20px 40px; display:flex; justify-content:space-between; align-items:center; }
    .header h1 { font-size:20px; }
    .header a { color:white; text-decoration:none; opacity:0.9; }
    .header a:hover { opacity:1; text-decoration:underline; }
    .container { max-width:1300px; margin:24px auto; padding:0 20px; }
    .filter-bar { background:white; border-radius:8px; padding:16px 20px; margin-bottom:20px; box-shadow:0 1px 3px rgba(0,0,0,0.1); display:flex; gap:12px; flex-wrap:wrap; align-items:center; }
    .filter-bar select, .filter-bar input { padding:8px 12px; border:1px solid #ddd; border-radius:4px; font-size:14px; min-width:200px; }
    .filter-bar button { padding:8px 20px; background:#1a73e8; color:white; border:none; border-radius:4px; cursor:pointer; font-size:14px; }
    .filter-bar button:hover { background:#1557b0; }
    .filter-bar a.clear { color:#e53935; font-size:13px; text-decoration:none; }
    .source-badge { font-size:12px; color:#888; background:#f5f5f5; padding:4px 10px; border-radius:10px; }
    table { width:100%; border-collapse:collapse; background:white; border-radius:8px; box-shadow:0 1px 3px rgba(0,0,0,0.1); overflow:hidden; }
    th { background:#1a73e8; color:white; padding:10px 12px; text-align:left; font-size:13px; font-weight:500; }
    td { padding:10px 12px; border-bottom:1px solid #f0f0f0; vertical-align:top; }
    tr:last-child td { border-bottom:none; }
    tr:hover td { background:#fafafa; }
    .count { color:#666; font-size:14px; }
  </style>
</head>
<body>
  <div class="header">
    <h1>&#x1F3E5; Specialists &amp; Services Directory</h1>
    <div style="display:flex; gap:20px; align-items:center;">
      <span class="source-badge">Source: ${result.source === 'ocean' ? 'Ocean Health Map (live)' : 'Curated directory'}</span>
      <a href="/dashboard">&larr; Dashboard</a>
    </div>
  </div>
  <div class="container">
    <div class="filter-bar">
      <form method="GET" action="/specialists" style="display:flex; gap:12px; flex-wrap:wrap; align-items:center; width:100%;">
        <select name="category">
          <option value="">All Specialties</option>
          ${specialties.map((s) => `<option value="${s}"${category === s ? ' selected' : ''}>${s}</option>`).join('')}
        </select>
        <input type="text" name="q" placeholder="Search services, specialist, facility..." value="${q}">
        <button type="submit">Search</button>
        ${(category || q) ? '<a class="clear" href="/specialists">Clear</a>' : ''}
        <a href="/api/specialists.csv?category=${encodeURIComponent(category)}&q=${encodeURIComponent(q)}" style="margin-left:auto; color:#1a73e8; text-decoration:none; font-size:13px; font-weight:600;">Download CSV</a>
        <span class="count" style="margin-left:8px;">${result.data.length} result${result.data.length !== 1 ? 's' : ''}</span>
      </form>
    </div>
    <table>
      <thead>
        <tr>
          <th>Facility</th>
          <th>Address</th>
          <th>Phone / Fax</th>
          <th>Specialty</th>
          <th>Services</th>
          <th>Specialist</th>
          <th>Wait Time</th>
          <th>Accepting</th>
        </tr>
      </thead>
      <tbody>
        ${rows || '<tr><td colspan="8" style="text-align:center; color:#999; padding:40px;">No results found.</td></tr>'}
      </tbody>
    </table>
  </div>
</body>
</html>`);
}

/**
 * GET /launch/ocean
 * EHR-initiated SMART launch to Ocean.
 * ?action=viewMap|referDirect|searchHealthMap|viewHealthServices|portal
 */
function launchOcean(req, res) {
  const baseUrl = config.baseUrl;
  const siteNum = config.oceanSiteNumber;
  const action = req.query.action || 'viewMap';
  const resource = req.query.resource || '';
  const oceanBase = 'https://test.cognisantmd.com';
  const iss = encodeURIComponent(`${baseUrl}/fhir`);
  const encKey = config.oceanEncryptionKey ? `&siteEncryptionKey=${encodeURIComponent(config.oceanEncryptionKey)}` : '';
  const resourceParam = resource ? `&resource=${encodeURIComponent(resource)}` : '';
  const launchUrl = `${oceanBase}/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=${encodeURIComponent(action)}${encKey}${resourceParam}`;
  res.redirect(launchUrl);
}

/**
 * GET /encounter
 * Encounter document page — shows patient demographics + full clinical profile.
 * The clinical summary shows exactly what Ocean will auto-fill via $everything.
 */
function encounterPage(req, res) {
  const currentPatientId = req.session.currentPatient || 'patient-1';
  const patient = fhirService.listPatients().find((p) => p.id === currentPatientId) || fhirService.listPatients()[0];
  const bareServiceRequestId = `draft-sr-${patient.id}`;          // FHIR endpoint key
  const serviceRequestId     = `ServiceRequest/${bareServiceRequestId}`; // full FHIR ref

  // Get clinical summary to preview what Ocean will auto-fill
  const clinical = fhirService.getClinicalSummary(patient.id) || { conditions: [], medications: [], allergies: [], familyHistory: [], vitals: [], immunizations: [] };

  // Build HTML rows for each clinical section
  const conditionRows   = clinical.conditions.map((c) => `<tr><td>${c.display}</td><td>${c.onset}</td><td><span class="badge green">Active</span></td></tr>`).join('');
  const medicationRows  = clinical.medications.map((m) => `<tr><td>${m.dosageText || m.display}</td><td>${m.started}</td><td><span class="badge blue">Active</span></td></tr>`).join('');
  const allergyRows     = clinical.allergies.map((a) => `<tr><td>${a.display}</td><td>${a.reaction}</td><td><span class="badge ${a.severity === 'severe' ? 'red' : a.severity === 'moderate' ? 'orange' : 'yellow'}">${a.severity}</span></td></tr>`).join('');
  const familyHistRows  = clinical.familyHistory.map((f) => `<tr><td style="text-transform:capitalize">${f.display}</td><td>${f.conditionText}</td></tr>`).join('');

  // Latest vitals (first BP, weight, height, BMI found)
  const bp = clinical.vitals.find((v) => v.loinc === '55284-4');
  const wt = clinical.vitals.find((v) => v.loinc === '29463-7');
  const ht = clinical.vitals.find((v) => v.loinc === '8302-2');
  const bmi = clinical.vitals.find((v) => v.loinc === '39156-5');
  const vitalsHtml = [
    bp  ? `<div class="vital-box"><span class="vital-label">BP</span><span class="vital-val">${bp.systolic}/${bp.diastolic} mmHg</span></div>` : '',
    wt  ? `<div class="vital-box"><span class="vital-label">Weight</span><span class="vital-val">${wt.value} kg</span></div>` : '',
    ht  ? `<div class="vital-box"><span class="vital-label">Height</span><span class="vital-val">${ht.value} cm</span></div>` : '',
    bmi ? `<div class="vital-box"><span class="vital-label">BMI</span><span class="vital-val">${bmi.value} kg/m²</span></div>` : '',
  ].filter(Boolean).join('');

  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Encounter Document — ${patient.name}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f0f4f8; color: #1f2937; }
    .header { background: linear-gradient(135deg, #1a73e8 0%, #0d47a1 100%); color: white; padding: 16px 28px; display: flex; justify-content: space-between; align-items: center; }
    .header h1 { font-size: 20px; }
    .header a { color: white; text-decoration: none; font-size: 14px; opacity: 0.9; }
    .header a:hover { text-decoration: underline; }
    .container { max-width: 1040px; margin: 24px auto; padding: 0 20px; }
    .card { background: white; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,0.10); padding: 22px 24px; margin-bottom: 18px; }
    .card h2 { font-size: 20px; margin-bottom: 4px; }
    .card h3 { font-size: 16px; color: #1a73e8; margin-bottom: 14px; display: flex; align-items: center; gap: 8px; }
    .demo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 14px; }
    .demo-item label { display: block; font-size: 11px; color: #9ca3af; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 2px; }
    .demo-item div { font-size: 14px; font-weight: 500; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px; }
    .btn.primary  { background: #0d652d; color: white; }
    .btn.primary:hover  { background: #0a4d22; }
    .btn.secondary { background: #e8f0fe; color: #1a73e8; }
    .btn.secondary:hover { background: #dbe8fd; }
    .btn.grey { background: #f3f4f6; color: #374151; }
    .btn.grey:hover { background: #e5e7eb; }
    .autofill-banner { margin-top: 14px; padding: 10px 14px; background: #ecfdf5; border: 1px solid #6ee7b7; border-radius: 8px; font-size: 13px; color: #065f46; }
    .autofill-banner strong { color: #047857; }
    /* Clinical tables */
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; padding: 6px 10px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #6b7280; border-bottom: 1px solid #e5e7eb; }
    td { padding: 7px 10px; border-bottom: 1px solid #f3f4f6; }
    tr:last-child td { border-bottom: none; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; }
    .badge.green  { background: #dcfce7; color: #166534; }
    .badge.blue   { background: #dbeafe; color: #1e40af; }
    .badge.red    { background: #fee2e2; color: #991b1b; }
    .badge.orange { background: #ffedd5; color: #9a3412; }
    .badge.yellow { background: #fef9c3; color: #854d0e; }
    /* Vitals row */
    .vitals-row { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 2px; }
    .vital-box { background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 16px; min-width: 110px; }
    .vital-label { display: block; font-size: 11px; color: #9ca3af; text-transform: uppercase; letter-spacing: .04em; }
    .vital-val { display: block; font-size: 17px; font-weight: 700; color: #111827; margin-top: 2px; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    .section-label { font-size: 11px; color: #9ca3af; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 6px; }
    @media (max-width: 700px) { .demo-grid { grid-template-columns: 1fr 1fr; } .two-col { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>Encounter Document</h1>
    <div style="display:flex;gap:20px;align-items:center;">
      <a href="/encounter">Encounter</a>
      <a href="/dashboard">Dashboard</a>
    </div>
  </div>

  <div class="container">

    <!-- ── Patient Header ─────────────────────────────── -->
    <div class="card">
      <h2>${patient.name}</h2>
      <div style="color:#6b7280;font-size:13px;margin-top:3px;">MRN: ${patient.mrn} &nbsp;|&nbsp; DOB: ${patient.dob} &nbsp;|&nbsp; ${patient.gender}</div>

      <div class="demo-grid">
        <div class="demo-item"><label>Encounter Date</label><div>${new Date().toLocaleDateString('en-CA')}</div></div>
        <div class="demo-item"><label>Encounter Type</label><div>Outpatient Follow-up</div></div>
        <div class="demo-item"><label>Physician</label><div>Dr. Shaheryar Ali</div></div>
        <div class="demo-item"><label>Phone (Mobile)</label><div>${patient.phone}</div></div>
        <div class="demo-item"><label>Draft ServiceRequest</label><div style="font-size:12px;word-break:break-all;">${serviceRequestId}</div></div>
        <div class="demo-item"><label>Ocean Site</label><div>#${config.oceanSiteNumber}</div></div>
      </div>

      <div class="actions">
        <a class="btn primary" href="/encounter/referral?patientId=${encodeURIComponent(patient.id)}" target="_blank" rel="noopener">&#43; New Referral (Ocean)</a>
        <a class="btn secondary" href="/fhir/Patient/${encodeURIComponent(patient.id)}/$everything" target="_blank" rel="noopener">View \$everything JSON</a>
        <a class="btn grey" href="/fhir/ServiceRequest/${encodeURIComponent(bareServiceRequestId)}" target="_blank" rel="noopener">View ServiceRequest JSON</a>
      </div>

      <div class="autofill-banner">
        <strong>&#10003; $everything active</strong> — Ocean will auto-fill:
        <strong>Diagnoses</strong>, <strong>Medications</strong>, <strong>Allergies</strong>, <strong>Family History</strong>, <strong>Vitals</strong> and <strong>Immunizations</strong>
        from the FHIR bundle below. Reason for Referral and specialty-specific fields are completed by the physician inside Ocean.
      </div>
    </div>

    <!-- ── Vitals ─────────────────────────────────────── -->
    ${vitalsHtml ? `<div class="card">
      <h3>&#128200; Latest Vitals <span style="font-size:12px;color:#9ca3af;font-weight:400;">(auto-fills Ocean Lab Values section)</span></h3>
      <div class="vitals-row">${vitalsHtml}</div>
    </div>` : ''}

    <!-- ── Problem List + Medications ────────────────── -->
    <div class="two-col">
      <div class="card">
        <h3>&#9889; Active Conditions <span style="font-size:12px;color:#9ca3af;font-weight:400;">(fills Diagnosis / Problem List)</span></h3>
        <table>
          <thead><tr><th>Condition</th><th>Onset</th><th>Status</th></tr></thead>
          <tbody>${conditionRows || '<tr><td colspan="3" style="color:#9ca3af">No conditions on record</td></tr>'}</tbody>
        </table>
      </div>
      <div class="card">
        <h3>&#128138; Current Medications <span style="font-size:12px;color:#9ca3af;font-weight:400;">(fills Medications section)</span></h3>
        <table>
          <thead><tr><th>Medication / Dosage</th><th>Started</th><th>Status</th></tr></thead>
          <tbody>${medicationRows || '<tr><td colspan="3" style="color:#9ca3af">No medications on record</td></tr>'}</tbody>
        </table>
      </div>
    </div>

    <!-- ── Allergies + Family History ────────────────── -->
    <div class="two-col">
      <div class="card">
        <h3>&#9888;&#65039; Allergies <span style="font-size:12px;color:#9ca3af;font-weight:400;">(fills Allergies section)</span></h3>
        <table>
          <thead><tr><th>Allergen</th><th>Reaction</th><th>Severity</th></tr></thead>
          <tbody>${allergyRows || '<tr><td colspan="3" style="color:#9ca3af">No known allergies</td></tr>'}</tbody>
        </table>
      </div>
      <div class="card">
        <h3>&#128106; Family History <span style="font-size:12px;color:#9ca3af;font-weight:400;">(fills Family History section)</span></h3>
        <table>
          <thead><tr><th>Relation</th><th>Condition</th></tr></thead>
          <tbody>${familyHistRows || '<tr><td colspan="2" style="color:#9ca3af">No family history on record</td></tr>'}</tbody>
        </table>
      </div>
    </div>

    <!-- ── Immunizations ─────────────────────────────── -->
    ${clinical.immunizations.length ? `<div class="card">
      <h3>&#128137; Immunizations <span style="font-size:12px;color:#9ca3af;font-weight:400;">(fills Immunizations section)</span></h3>
      <table>
        <thead><tr><th>Vaccine</th><th>Date</th></tr></thead>
        <tbody>${clinical.immunizations.map((i) => `<tr><td>${i.display}</td><td>${i.date}</td></tr>`).join('')}</tbody>
      </table>
    </div>` : ''}

    <!-- ── Physician Notes ────────────────────────────── -->
    <div class="card">
      <h3>&#128203; Encounter Notes</h3>
      <p style="font-size:14px;line-height:1.7;color:#374151;">
        Patient reviewed in follow-up. Clinical profile populated from Alembico records and transmitted to Ocean via FHIR $everything on referral launch.
        Physician to complete Reason for Referral, specialist selection, and any specialty-specific history checklist items inside Ocean.
      </p>
    </div>

  </div>
</body>
</html>`);
}

/**
 * GET /encounter/referral
 * Dev link target from encounter docs. Redirects to Ocean referDirect launch.
 */
function encounterReferralLaunch(req, res) {
  const patientId = typeof req.query.patientId === 'string' ? req.query.patientId.trim() : '';
  const resource = typeof req.query.resource === 'string' ? req.query.resource.trim() : '';

  if (patientId) {
    const validPatient = fhirService.listPatients().some((p) => p.id === patientId);
    if (validPatient) req.session.currentPatient = patientId;
  }

  // action=viewMap opens Ocean Healthmap so physician can search for and select
  // a specialist. referDirect requires an Ocean Directory Listing ID (not our
  // internal ServiceRequest ID) so we use viewMap for the general referral flow.
  // The ServiceRequest link-back goes in the token fhirContext (see authController).
  const params = new URLSearchParams({ action: 'viewMap' });
  res.redirect(`/launch/ocean?${params.toString()}`);
}

function buildLaunchContext(req) {
  const currentPatientId = req.session.currentPatient || 'patient-1';
  const patient = fhirService.getPatientById(currentPatientId);
  return {
    source: 'alembico',
    user: req.session.user || 'unknown',
    patientId: currentPatientId,
    patient,
    issuedAt: new Date().toISOString(),
  };
}

/**
 * GET /launch/physician-view
 * Generates a short-lived launch token and redirects to external physician app.
 */
function launchPhysicianView(req, res) {
  if (!config.physicianAppUrl) {
    return res.status(500).json({ error: 'PHYSICIAN_APP_URL not configured' });
  }

  let target;
  try {
    target = new URL(config.physicianAppUrl);
  } catch (_e) {
    return res.status(500).json({ error: 'Invalid PHYSICIAN_APP_URL configuration' });
  }

  const token = store.createLaunchToken(buildLaunchContext(req));
  target.searchParams.set('launchToken', token);
  target.searchParams.set('source', 'alembico');
  res.redirect(target.toString());
}

function validIntegrationKey(req) {
  if (!config.integrationSharedSecret) return true;
  const sent = req.headers['x-alembico-integration-key'];
  return safeCompare(String(sent || ''), config.integrationSharedSecret);
}

/**
 * GET /api/integrations/launch-context?token=...
 * External app exchanges one-time token for full patient context.
 */
function launchContext(req, res) {
  if (!validIntegrationKey(req)) {
    return res.status(401).json({ error: 'Invalid integration key' });
  }

  const token = req.query.token;
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'Missing token' });
  }

  const payload = store.consumeLaunchToken(token);
  if (!payload) {
    return res.status(404).json({ error: 'Token invalid or expired' });
  }

  return res.json(payload);
}

/**
 * POST /api/integrations/referrals/complete
 * Accepts referral result callback from external physician app.
 */
function completeReferralFromExternal(req, res) {
  if (!validIntegrationKey(req)) {
    return res.status(401).json({ error: 'Invalid integration key' });
  }

  const { referralId, patientId, status, specialistName, appointmentStart, appointmentEnd, note } = req.body || {};
  if (!referralId || !status) {
    return res.status(400).json({ error: 'referralId and status are required' });
  }

  const supportedStatuses = new Set(['ordered', 'accepted', 'scheduled', 'completed', 'archived', 'cancelled', 'rejected']);
  if (!supportedStatuses.has(String(status))) {
    return res.status(400).json({ error: 'Unsupported status' });
  }

  const existing = store.getReferral(referralId) || {};
  store.upsertReferral(referralId, {
    patientId: patientId || existing.patientId,
    patientName: existing.patientName,
    specialistName: specialistName || existing.specialistName,
    appointmentStart: appointmentStart || existing.appointmentStart,
    appointmentEnd: appointmentEnd || existing.appointmentEnd,
    status,
    businessStatus: note || 'Updated by external physician app',
  });

  store.addNotification({
    referralId,
    type: 'integration',
    message: `External physician app updated referral ${referralId.substring(0, 8)}... to ${status}`,
  });

  return res.json({ status: 'ok', referralId, updatedTo: status });
}

/**
 * GET /fhir-test
 * End-to-end test and inspection page.
 * Shows exactly what data Ocean receives, and explains the auto-fill flow.
 */
async function fhirTestPage(req, res) {
  const { CLINICAL_DATA } = require('../services/fhirService');
  const patients = fhirService.listPatients();
  const currentPatientId = req.session.currentPatient || 'patient-1';
  const currentPatient = fhirService.getPatientById(currentPatientId);
  const clinical = CLINICAL_DATA[currentPatientId] || CLINICAL_DATA['patient-1'];
  const base = config.baseUrl;
  const siteNum = config.oceanSiteNumber;
  const iss = encodeURIComponent(`${base}/fhir`);
  const encKey = config.oceanEncryptionKey ? `&siteEncryptionKey=${encodeURIComponent(config.oceanEncryptionKey)}` : '';
  const oceanLaunchUrl = `https://test.cognisantmd.com/sso/smart/auth?siteNum=${siteNum}&iss=${iss}&action=viewMap${encKey}`;

  const p = currentPatient;
  const hcn = p.identifier?.find(i => i.system?.includes('ca-on-patient-hcn'))?.value || '—';
  const mrn = p.identifier?.find(i => i.type?.coding?.[0]?.code === 'MR')?.value || '—';

  const condRows = clinical.conditions.map(c =>
    `<tr><td>${c.display}</td><td>${c.onset}</td><td><code>${c.code}</code></td></tr>`).join('');
  const medRows = clinical.medications.map(m =>
    `<tr><td>${m.display}</td><td>${m.started}</td><td><code>${m.rxnorm}</code></td></tr>`).join('');
  const allergyRows = clinical.allergies.map(a =>
    `<tr><td>${a.display}</td><td style="color:${a.severity==='severe'?'#c62828':'#e65100'}">${a.severity}</td><td>${a.reaction}</td></tr>`).join('');
  const fhRows = clinical.familyHistory.map(f =>
    `<tr><td>${f.display}</td><td>${f.conditionText}</td></tr>`).join('');

  const patientOptions = patients.map(pt =>
    `<option value="${pt.id}"${pt.id === currentPatientId ? ' selected' : ''}>${pt.name} — ${pt.mrn}</option>`).join('');

  res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FHIR Auto-Fill Test — Alembico</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:#f5f7fa; color:#333; }
    .header { background:linear-gradient(135deg,#1a73e8 0%,#0d47a1 100%); color:white; padding:20px 40px; display:flex; justify-content:space-between; align-items:center; }
    .header h1 { font-size:20px; }
    .header a { color:white; text-decoration:none; opacity:0.9; }
    .header a:hover { opacity:1; text-decoration:underline; }
    .container { max-width:1200px; margin:24px auto; padding:0 24px; }
    .card { background:white; border-radius:8px; padding:24px; box-shadow:0 1px 3px rgba(0,0,0,0.1); margin-bottom:20px; }
    .card h2 { font-size:17px; color:#1a73e8; margin-bottom:16px; padding-bottom:8px; border-bottom:2px solid #e8f0fe; }
    .card h3 { font-size:14px; color:#444; margin:16px 0 8px; font-weight:600; }
    .flow-steps { display:grid; grid-template-columns:repeat(5,1fr); gap:0; }
    .step { text-align:center; position:relative; }
    .step-num { width:36px; height:36px; border-radius:50%; background:#1a73e8; color:white; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:15px; margin:0 auto 8px; }
    .step-title { font-size:12px; font-weight:600; color:#333; }
    .step-desc { font-size:11px; color:#666; margin-top:4px; line-height:1.4; }
    .step::after { content:''; position:absolute; top:18px; left:50%; width:100%; height:2px; background:#c5cae9; z-index:0; }
    .step:last-child::after { display:none; }
    .step-num { position:relative; z-index:1; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th { background:#f5f7fa; padding:8px 10px; text-align:left; font-size:12px; color:#555; border-bottom:2px solid #e0e0e0; }
    td { padding:8px 10px; border-bottom:1px solid #f0f0f0; }
    tr:last-child td { border-bottom:none; }
    .field-row { display:flex; gap:8px; margin-bottom:8px; }
    .field-label { font-size:12px; color:#888; width:140px; flex-shrink:0; padding-top:2px; }
    .field-val { font-size:13px; font-weight:500; }
    .endpoint-box { background:#1e1e1e; color:#d4d4d4; border-radius:6px; padding:14px 18px; font-family:monospace; font-size:13px; margin:8px 0; overflow-x:auto; }
    .endpoint-box .method { color:#569cd6; }
    .endpoint-box .url { color:#ce9178; }
    .endpoint-box .comment { color:#6a9955; }
    .badge { display:inline-block; padding:2px 8px; border-radius:10px; font-size:11px; font-weight:600; }
    .badge-blue { background:#e8f0fe; color:#1a73e8; }
    .badge-green { background:#e8f5e9; color:#2e7d32; }
    .badge-orange { background:#fff3e0; color:#e65100; }
    .patient-sel { display:flex; gap:10px; align-items:center; margin-bottom:16px; }
    .patient-sel select { padding:8px 12px; border:1px solid #ddd; border-radius:4px; font-size:14px; }
    .patient-sel button { padding:8px 18px; background:#1a73e8; color:white; border:none; border-radius:4px; cursor:pointer; font-size:14px; }
    .patient-sel button:hover { background:#1557b0; }
    .launch-btn { display:inline-block; padding:12px 28px; background:#0d652d; color:white; text-decoration:none; border-radius:6px; font-weight:600; font-size:15px; }
    .launch-btn:hover { background:#0a4d22; }
    .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
    .json-box { background:#f8f9fa; border:1px solid #e0e0e0; border-radius:6px; padding:12px; font-family:monospace; font-size:11px; white-space:pre-wrap; word-break:break-all; max-height:200px; overflow-y:auto; color:#333; }
    .response-area { background:#f8f9fa; border:1px solid #e0e0e0; border-radius:6px; padding:12px; font-family:monospace; font-size:11px; white-space:pre-wrap; max-height:300px; overflow-y:auto; color:#333; margin-top:8px; min-height:60px; }
    .btn { padding:8px 18px; background:#1a73e8; color:white; border:none; border-radius:4px; cursor:pointer; font-size:13px; margin:4px; }
    .btn:hover { background:#1557b0; }
    .btn.secondary { background:#5f6368; }
    @media(max-width:768px){ .flow-steps,.grid2 { grid-template-columns:1fr; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>&#x1F9EA; FHIR Auto-Fill Test &amp; Flow Inspector</h1>
    <div style="display:flex;gap:20px;">
      <a href="/dashboard">&larr; Dashboard</a>
      <a href="/specialists">Specialists</a>
    </div>
  </div>

  <div class="container">

    <!-- Flow Diagram -->
    <div class="card">
      <h2>&#x1F504; End-to-End Auto-Fill Flow</h2>
      <div class="flow-steps">
        <div class="step">
          <div class="step-num">1</div>
          <div class="step-title">Select Patient</div>
          <div class="step-desc">Alembico staff selects patient on dashboard. Session stores patient ID.</div>
        </div>
        <div class="step">
          <div class="step-num">2</div>
          <div class="step-title">SMART Launch</div>
          <div class="step-desc">Click "New Referral" → browser opens Ocean with <code>iss=</code> pointing to our FHIR server.</div>
        </div>
        <div class="step">
          <div class="step-num">3</div>
          <div class="step-title">OAuth + Token</div>
          <div class="step-desc">Ocean calls <code>/authorize</code> → <code>/token</code>. We return <code>patient=patient-id</code> in the token response.</div>
        </div>
        <div class="step">
          <div class="step-num">4</div>
          <div class="step-title">FHIR Fetch</div>
          <div class="step-desc">Ocean calls <code>GET /fhir/Patient/:id</code> and <code>/$everything</code> using the Bearer token.</div>
        </div>
        <div class="step">
          <div class="step-num">5</div>
          <div class="step-title">Form Pre-filled</div>
          <div class="step-desc">Ocean populates: name, DOB, HCN, address, conditions, medications, allergies.</div>
        </div>
      </div>
    </div>

    <!-- Patient Selector -->
    <div class="card">
      <h2>&#x1F465; Step 1 — Select Active Patient</h2>
      <p style="font-size:13px;color:#666;margin-bottom:12px;">Choose which patient's data will be sent to Ocean when you click "New Referral". This simulates the EHR session context.</p>
      <div class="patient-sel">
        <select id="patSel">${patientOptions}</select>
        <button onclick="switchPat()">Set Active Patient</button>
        <span id="patMsg" style="font-size:13px;color:#2e7d32;"></span>
      </div>

      <!-- Demographics -->
      <div class="grid2">
        <div>
          <h3>&#x1F4CB; Patient Demographics (sent to Ocean)</h3>
          <div class="field-row"><span class="field-label">Full Name</span><span class="field-val">${p.name?.[0]?.text || '—'}</span></div>
          <div class="field-row"><span class="field-label">Date of Birth</span><span class="field-val">${p.birthDate || '—'}</span></div>
          <div class="field-row"><span class="field-label">Gender</span><span class="field-val" style="text-transform:capitalize">${p.gender || '—'}</span></div>
          <div class="field-row"><span class="field-label">Health Card (HCN)</span><span class="field-val">${hcn}</span></div>
          <div class="field-row"><span class="field-label">MRN</span><span class="field-val">${mrn}</span></div>
          <div class="field-row"><span class="field-label">Phone</span><span class="field-val">${p.telecom?.find(t=>t.system==='phone')?.value || '—'}</span></div>
          <div class="field-row"><span class="field-label">Email</span><span class="field-val">${p.telecom?.find(t=>t.system==='email')?.value || '—'}</span></div>
          <div class="field-row"><span class="field-label">Address</span><span class="field-val">${p.address?.[0]?.line?.[0] || '—'}, ${p.address?.[0]?.city || ''} ${p.address?.[0]?.state || ''} ${p.address?.[0]?.postalCode || ''}</span></div>
        </div>
        <div>
          <h3>&#x1F4E1; Raw FHIR Patient JSON (what Ocean receives)</h3>
          <div class="json-box" id="patientJson">Loading...</div>
          <button class="btn secondary" style="margin-top:8px;" onclick="copyJson('patientJson')">Copy JSON</button>
        </div>
      </div>
    </div>

    <!-- Clinical Data -->
    <div class="card">
      <h2>&#x1FA7A; Step 4 — Clinical Data ($everything bundle sent to Ocean)</h2>
      <p style="font-size:13px;color:#666;margin-bottom:16px;">
        Ocean calls <code>GET ${base}/fhir/Patient/${currentPatientId}/$everything</code> to get the full patient profile for the referral form's "Cumulative Patient Profile" section.
      </p>

      <div class="grid2">
        <div>
          <h3>&#x1F9EC; Active Conditions</h3>
          <table><thead><tr><th>Condition</th><th>Onset</th><th>SNOMED</th></tr></thead><tbody>${condRows}</tbody></table>

          <h3 style="margin-top:16px;">&#x1F48A; Current Medications</h3>
          <table><thead><tr><th>Medication</th><th>Started</th><th>RxNorm</th></tr></thead><tbody>${medRows}</tbody></table>
        </div>
        <div>
          <h3>&#x26A0;&#xFE0F; Allergies</h3>
          <table><thead><tr><th>Allergen</th><th>Severity</th><th>Reaction</th></tr></thead><tbody>${allergyRows}</tbody></table>

          <h3 style="margin-top:16px;">&#x1F9EC; Family History</h3>
          <table><thead><tr><th>Relation</th><th>Condition</th></tr></thead><tbody>${fhRows}</tbody></table>
        </div>
      </div>
    </div>

    <!-- API Endpoints Test -->
    <div class="card">
      <h2>&#x1F527; Step 4 — Test FHIR Endpoints (simulate Ocean's calls)</h2>
      <p style="font-size:13px;color:#666;margin-bottom:16px;">Click to call the same endpoints Ocean calls after the SMART launch. Watch the service log for <code>[FHIR]</code> entries.</p>

      <div class="endpoint-box">
        <span class="comment"># 1. Discover SMART configuration (Ocean does this first)</span><br>
        <span class="method">GET</span> <span class="url">${base}/.well-known/smart-configuration</span>
      </div>
      <button class="btn" onclick="testEndpoint('${base}/.well-known/smart-configuration', 'resp1')">Test Discovery</button>
      <div class="response-area" id="resp1">Click to test...</div>

      <div class="endpoint-box" style="margin-top:16px;">
        <span class="comment"># 2. Read patient demographics</span><br>
        <span class="method">GET</span> <span class="url">${base}/fhir/Patient/${currentPatientId}</span>
      </div>
      <button class="btn" onclick="testEndpoint('${base}/fhir/Patient/${currentPatientId}', 'resp2')">Test Patient Read</button>
      <div class="response-area" id="resp2">Click to test...</div>

      <div class="endpoint-box" style="margin-top:16px;">
        <span class="comment"># 3. Get full clinical profile (conditions, medications, allergies)</span><br>
        <span class="method">GET</span> <span class="url">${base}/fhir/Patient/${currentPatientId}/$everything</span>
      </div>
      <button class="btn" onclick="testEndpoint('${base}/fhir/Patient/${currentPatientId}/%24everything', 'resp3')">Test $everything</button>
      <button class="btn secondary" onclick="copyResp('resp3')">Copy Response</button>
      <div class="response-area" id="resp3">Click to test...</div>
    </div>

    <!-- Launch -->
    <div class="card">
      <h2>&#x1F680; Step 2 — Launch Ocean (auto-fill will happen automatically)</h2>
      <p style="font-size:13px;color:#666;margin-bottom:16px;">
        Click the button below. Ocean opens in a new tab, calls our FHIR endpoints, and auto-populates the referral form with <strong>${p.name?.[0]?.text}</strong>'s data.
        Watch the service log (<code>daemon/alembicocean.out.log</code>) for <code>[FHIR]</code> lines confirming Ocean fetched the data.
      </p>
      <a href="${oceanLaunchUrl}" target="_blank" rel="noopener" class="launch-btn">&#x1F4CB; Launch Ocean — Refer ${p.name?.[0]?.text}</a>
      <div style="margin-top:16px; padding:12px; background:#fff3e0; border-left:4px solid #ff9800; border-radius:0 4px 4px 0; font-size:13px;">
        <strong>After launching Ocean:</strong>
        <ol style="margin-top:8px; padding-left:20px; line-height:2;">
          <li>Ocean authenticates via SMART → our <code>/authorize</code> → <code>/token</code></li>
          <li>Token response includes <code>"patient": "${currentPatientId}"</code></li>
          <li>Ocean calls <code>GET /fhir/Patient/${currentPatientId}</code> → name, DOB, HCN, address pre-filled</li>
          <li>Ocean calls <code>GET /fhir/Patient/${currentPatientId}/$everything</code> → conditions, meds, allergies pre-filled</li>
          <li>Fill in the referral reason, select a specialist, and submit</li>
          <li>Ocean sends webhook to <code>POST /fhir/\\$process-messages</code> → appears in dashboard</li>
        </ol>
      </div>
    </div>

    <!-- Referral Tracking -->
    <div class="card">
      <h2>&#x1F4E8; Step 5–6 — Webhook &amp; Status Tracking</h2>
      <p style="font-size:13px;color:#666;margin-bottom:12px;">After you submit a referral in Ocean, it sends these webhook events to our endpoint:</p>
      <table>
        <thead><tr><th>Ocean Event Code</th><th>Description</th><th>Mapped Status</th></tr></thead>
        <tbody>
          <tr><td><code>add-service-request</code></td><td>Referral created &amp; sent to specialist</td><td><span class="badge badge-orange">active</span></td></tr>
          <tr><td><code>notify-add-service-request</code></td><td>Copy of referral to EHR</td><td><span class="badge badge-orange">active</span></td></tr>
          <tr><td><code>notify-update-status</code> (accepted)</td><td>Specialist accepted referral</td><td><span class="badge badge-green">accepted</span></td></tr>
          <tr><td><code>notify-update-status</code> (in-progress)</td><td>Appointment scheduled</td><td><span class="badge badge-blue">scheduled</span></td></tr>
          <tr><td><code>notify-add-appointment</code></td><td>Appointment date confirmed</td><td><span class="badge badge-blue">scheduled</span></td></tr>
          <tr><td><code>revoke-service-request</code></td><td>Referral cancelled</td><td><span class="badge" style="background:#fce4ec;color:#c62828;">cancelled</span></td></tr>
          <tr><td><code>send-communication-from-provider</code></td><td>Message from specialist</td><td><span class="badge" style="background:#f3e5f5;color:#6a1b9a;">message</span></td></tr>
        </tbody>
      </table>
      <div style="margin-top:12px; font-size:13px;">
        <a href="/api/referrals" style="color:#1a73e8;">View referrals JSON &rarr;</a> &nbsp;|&nbsp;
        <a href="/dashboard" style="color:#1a73e8;">Dashboard (referral list) &rarr;</a>
      </div>
    </div>

  </div>

  <script>
    async function testEndpoint(url, targetId) {
      const el = document.getElementById(targetId);
      el.textContent = 'Fetching...';
      try {
        const r = await fetch(url, { headers: { Accept: 'application/json,application/fhir+json' } });
        const data = await r.json();
        el.textContent = JSON.stringify(data, null, 2);
      } catch (e) {
        el.textContent = 'Error: ' + e.message;
      }
    }

    function copyJson(id) {
      navigator.clipboard.writeText(document.getElementById(id).textContent);
    }

    function copyResp(id) {
      navigator.clipboard.writeText(document.getElementById(id).textContent);
    }

    function switchPat() {
      const patientId = document.getElementById('patSel').value;
      fetch('/api/select-patient', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientId }),
      }).then(() => window.location.reload());
    }

    // Auto-load patient JSON
    testEndpoint('${base}/fhir/Patient/${currentPatientId}', 'patientJson');
  </script>
</body>
</html>`);
}

module.exports = {
  loginPage,
  loginSubmit,
  logout,
  requireAuth,
  dashboard,
  encounterPage,
  launchOcean,
  encounterReferralLaunch,
  launchPhysicianView,
  launchContext,
  completeReferralFromExternal,
  selectPatient,
  listPatientsApi,
  referralDetail,
  specialistsPage,
  fhirTestPage,
};
