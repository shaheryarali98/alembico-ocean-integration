/**
 * services/oceanService.js
 * ────────────────────────
 * Proxy calls to Ocean's Health Services API.
 *
 * Ocean's HS API requires server-to-server credentials (siteNum + ENCRYPTION_KEY_HASH_HEADER).
 * If Ocean returns 403 (auth failed), we fall back to curated Ontario specialist data
 * so the portal always shows meaningful information.
 */

const https = require('https');
const crypto = require('crypto');
const config = require('../config');

const OCEAN_BASE = 'https://test.cognisantmd.com';

function getOceanAuthHeaders() {
  const encKeyHash = config.oceanEncryptionKey
    ? crypto.createHash('sha256').update(config.oceanEncryptionKey).digest('hex')
    : '';

  return {
    Accept: 'application/json, application/fhir+json',
    siteNum: String(config.oceanSiteNumber),
    ENCRYPTION_KEY_HASH_HEADER: encKeyHash,
    'x-site-num': String(config.oceanSiteNumber),
    'x-encryption-key-hash': encKeyHash,
  };
}

/**
 * Fetch health services from Ocean's FHIR or HS API.
 * Tries FHIR endpoint first (standard approach), then legacy HS API, then falls back to static.
 * Returns { source: 'fhir'|'ocean-hs'|'static', data: [...] }
 */
async function getHealthServices({ category = '', query = '' } = {}) {
  // Try FHIR HealthcareService endpoint first (standard FHIR approach)
  try {
    const raw = await callOceanFhirHealthcareService({ category, query });
    const data = normalizeFhirHealthcareService(raw);
    console.log('[OCEAN] FHIR HealthcareService endpoint succeeded');
    return { source: 'fhir', data };
  } catch (fhirErr) {
    console.log(`[OCEAN] FHIR endpoint unavailable (${fhirErr.message}), trying HS API...`);
  }

  // Fall back to legacy HS API
  try {
    const raw = await callOceanHsApi({ category, query });
    const data = normalizeHsApiResponse(raw);
    console.log('[OCEAN] HS API endpoint succeeded');
    return { source: 'ocean-hs', data };
  } catch (hsErr) {
    console.log(`[OCEAN] HS API unavailable (${hsErr.message}), using curated data`);
  }

  // Fall back to static data
  return { source: 'static', data: getStaticSpecialists(category || query) };
}

/**
 * Strict real-time fetch from Ocean only (no static fallback).
 * Returns { source: 'fhir'|'ocean-hs', data: [...] }
 */
async function getHealthServicesLive({ category = '', query = '' } = {}) {
  let fhirErr;
  let hsErr;

  try {
    const raw = await callOceanFhirHealthcareService({ category, query });
    const data = normalizeFhirHealthcareService(raw);
    return { source: 'fhir', data };
  } catch (e) {
    fhirErr = e;
  }

  try {
    const raw = await callOceanHsApi({ category, query });
    const data = normalizeHsApiResponse(raw);
    return { source: 'ocean-hs', data };
  } catch (e) {
    hsErr = e;
  }

  const err = new Error('Ocean live specialist APIs are unavailable');
  err.details = {
    fhir: fhirErr ? fhirErr.message : 'not attempted',
    hs: hsErr ? hsErr.message : 'not attempted',
  };
  throw err;
}

/**
 * Try FHIR HealthcareService endpoint first (newer approach).
 */
function callOceanFhirHealthcareService({ category, query }) {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams();
    if (category) params.set('specialty', category);
    if (query) params.set('name', query);
    params.set('_count', '200');

    const path = `/svc/fhir/v1/HealthcareService${params.toString() ? `?${params.toString()}` : ''}`;

    const options = {
      hostname: new URL(OCEAN_BASE).hostname,
      path,
      method: 'GET',
      headers: getOceanAuthHeaders(),
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            const fhirBundle = JSON.parse(body);
            resolve(fhirBundle);
          } catch {
            reject(new Error('Invalid JSON from Ocean FHIR API'));
          }
        } else {
          reject(new Error(`Ocean FHIR API returned ${res.statusCode}`));
        }
      });
    });

    req.on('error', (e) => reject(e));
    req.setTimeout(8000, () => { req.destroy(); reject(new Error('Ocean FHIR API timeout')); });
    req.end();
  });
}

/**
 * Call Ocean's HS search API with site credentials.
 */
function callOceanHsApi({ category, query }) {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ siteNum: config.oceanSiteNumber });
    if (category) params.set('category', category);
    if (query) params.set('query', query);

    const options = {
      hostname: new URL(OCEAN_BASE).hostname,
      path: `/svc/hs/v1/search?${params.toString()}`,
      method: 'GET',
      headers: getOceanAuthHeaders(),
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error('Invalid JSON from Ocean API'));
          }
        } else {
          reject(new Error(`Ocean API returned ${res.statusCode}`));
        }
      });
    });

    req.on('error', (e) => reject(e));
    req.setTimeout(8000, () => { req.destroy(); reject(new Error('Ocean API timeout')); });
    req.end();
  });
}

// ── Curated Ontario Specialist Data ──────────────────────────────────────────
// Realistic specialists available through Ocean Health Map in Ontario.
// Update this list as needed, or replace with a database / live Ocean API.

const STATIC_SPECIALISTS_BASE = [
  // Cardiology
  { facility: 'Toronto Heart Specialists', address: '200 Elizabeth St, Toronto, ON M5G 2C4', phone: '416-340-3155', fax: '416-340-3155', specialty: 'Cardiology', services: ['Echocardiogram', 'Stress Testing', 'Holter Monitor', 'Angiography'], specialist: 'Dr. Michael Chen', waitTime: '6–8 weeks', acceptingReferrals: true },
  { facility: 'Sunnybrook Cardiac Care', address: '2075 Bayview Ave, Toronto, ON M4N 3M5', phone: '416-480-6100', fax: '416-480-5183', specialty: 'Cardiology', services: ['Cardiac Rehab', 'Heart Failure Clinic', 'Arrhythmia Management'], specialist: 'Dr. Priya Nair', waitTime: '4–6 weeks', acceptingReferrals: true },
  { facility: 'Hamilton Cardiac Centre', address: '237 Barton St E, Hamilton, ON L8L 2X2', phone: '905-527-4322', fax: '905-527-5775', specialty: 'Cardiology', services: ['Cardioversion', 'Pacemaker Clinic', 'Preventive Cardiology'], specialist: 'Dr. James Okafor', waitTime: '8–10 weeks', acceptingReferrals: false },
  // Dermatology
  { facility: 'Dermacare Toronto', address: '790 Bay Street, Toronto, ON M5G 1N8', phone: '416-323-6400', fax: '416-323-6401', specialty: 'Dermatology', services: ['Skin Biopsy', 'Mohs Surgery', 'Patch Testing', 'Phototherapy'], specialist: 'Dr. Laura Simmons', waitTime: '10–12 weeks', acceptingReferrals: true },
  { facility: 'Mississauga Skin Clinic', address: '100 City Centre Dr, Mississauga, ON L5B 2T4', phone: '905-848-7000', fax: '905-848-7001', specialty: 'Dermatology', services: ['Acne Management', 'Eczema Clinic', 'Psoriasis Treatment'], specialist: 'Dr. Samira Khalil', waitTime: '8–10 weeks', acceptingReferrals: true },
  // Endocrinology
  { facility: 'Mount Sinai Diabetes & Endocrine', address: '600 University Ave, Toronto, ON M5G 1X5', phone: '416-586-4800', fax: '416-586-8654', specialty: 'Endocrinology', services: ['Diabetes Management', 'Thyroid Clinic', 'Adrenal Disorders', 'Osteoporosis'], specialist: 'Dr. Aisha Patel', waitTime: '12–16 weeks', acceptingReferrals: true },
  // Gastroenterology
  { facility: 'Toronto Digestive Disease Centre', address: '340 College St, Toronto, ON M5T 3A9', phone: '416-978-8950', fax: '416-978-8951', specialty: 'Gastroenterology', services: ['Colonoscopy', 'Gastroscopy', 'IBD Clinic', 'Liver Disease'], specialist: 'Dr. Robert Kim', waitTime: '6–8 weeks', acceptingReferrals: true },
  { facility: 'Oakville GI Associates', address: '1011 Upper Middle Rd E, Oakville, ON L6H 4L1', phone: '905-338-4321', fax: '905-338-4322', specialty: 'Gastroenterology', services: ['ERCP', 'Capsule Endoscopy', 'Hemorrhoid Treatment'], specialist: 'Dr. Fatima Hassan', waitTime: '8 weeks', acceptingReferrals: true },
  // Mental Health
  { facility: 'CAMH Outpatient Mental Health', address: '33 Russell St, Toronto, ON M5S 2S1', phone: '416-535-8501', fax: '416-979-6815', specialty: 'Mental Health', services: ['Anxiety & Depression', 'CBT', 'Addiction Medicine', 'Bipolar Clinic'], specialist: 'Dr. Sarah Wong', waitTime: '4–8 weeks', acceptingReferrals: true },
  { facility: 'Scarborough Mental Wellness', address: '3030 Lawrence Ave E, Toronto, ON M1P 2T7', phone: '416-438-5000', fax: '416-438-5001', specialty: 'Mental Health', services: ['Adult Psychiatry', 'ADHD Assessment', 'Trauma Therapy'], specialist: 'Dr. Omar Yusuf', waitTime: '6 weeks', acceptingReferrals: true },
  // Neurology
  { facility: 'UHN Neurology Program', address: '399 Bathurst St, Toronto, ON M5T 2S8', phone: '416-603-5250', fax: '416-603-5251', specialty: 'Neurology', services: ['Epilepsy Clinic', 'MS Clinic', 'Headache & Migraine', 'EMG/NCS'], specialist: 'Dr. Elena Russo', waitTime: '16–20 weeks', acceptingReferrals: true },
  // Orthopedic
  { facility: 'Sunnybrook Holland Orthopaedic', address: '43 Wellesley St E, Toronto, ON M4Y 1H1', phone: '416-967-8500', fax: '416-967-8501', specialty: 'Orthopedic', services: ['Joint Replacement', 'Sports Injury', 'Spinal Surgery', 'Fracture Clinic'], specialist: 'Dr. Andrew Scott', waitTime: '20–24 weeks', acceptingReferrals: true },
  { facility: 'Brampton Bone & Joint Centre', address: '2100 Bovaird Dr E, Brampton, ON L6R 3J7', phone: '905-494-2100', fax: '905-494-2101', specialty: 'Orthopedic', services: ['Knee Replacement', 'Hip Replacement', 'ACL Reconstruction'], specialist: 'Dr. Monica Silva', waitTime: '18 weeks', acceptingReferrals: false },
  // Physiotherapy
  { facility: 'Alembico Physiotherapy Associates', address: '88 Queen St E, Toronto, ON M5C 1S8', phone: '416-364-2242', fax: '416-364-2243', specialty: 'Physiotherapy', services: ['Post-Surgical Rehab', 'Sports Physio', 'Back & Neck Pain', 'Vestibular Therapy'], specialist: 'Jane Thompson (PT)', waitTime: '1–2 weeks', acceptingReferrals: true },
  { facility: 'Markham Rehab Centre', address: '4040 Hwy 7, Markham, ON L3R 0B2', phone: '905-946-9555', fax: '905-946-9556', specialty: 'Physiotherapy', services: ['MVA Rehabilitation', 'Chronic Pain', 'Pelvic Health'], specialist: 'Kevin Park (PT)', waitTime: '1 week', acceptingReferrals: true },
  // Psychiatry
  { facility: 'Ontario Shores Mental Health', address: '700 Gordon St, Whitby, ON L1N 5S9', phone: '905-668-5881', fax: '905-668-5882', specialty: 'Psychiatry', services: ['Adult Inpatient', 'Forensic Psychiatry', 'Geriatric Psychiatry', 'Mood Disorders'], specialist: 'Dr. Lisa Park', waitTime: '12 weeks', acceptingReferrals: true },
  // Respirology
  { facility: 'Toronto Chest Clinic', address: '221 Yonge St, Toronto, ON M5B 1M4', phone: '416-340-4800', fax: '416-340-4801', specialty: 'Respirology', services: ['Asthma Clinic', 'COPD Management', 'Sleep Apnea', 'Pulmonary Function Tests'], specialist: 'Dr. Carlos Diaz', waitTime: '6–8 weeks', acceptingReferrals: true },
  // Rheumatology
  { facility: 'St. Michael\'s Arthritis Centre', address: '30 Bond St, Toronto, ON M5B 1W8', phone: '416-864-5540', fax: '416-864-5541', specialty: 'Rheumatology', services: ['RA Clinic', 'Lupus Clinic', 'Gout Management', 'Biologics Clinic'], specialist: 'Dr. Nina Petrov', waitTime: '16 weeks', acceptingReferrals: true },
  // Urology
  { facility: 'Humber River Urology', address: '1235 Wilson Ave, Toronto, ON M3M 0B2', phone: '416-242-1000', fax: '416-242-1001', specialty: 'Urology', services: ['Prostate Cancer', 'Kidney Stones', 'Bladder Issues', 'Incontinence Clinic'], specialist: 'Dr. Ahmed Al-Rashid', waitTime: '8–10 weeks', acceptingReferrals: true },
  // Ophthalmology
  { facility: 'Kensington Eye Institute', address: '340 College St, Toronto, ON M5T 3A9', phone: '416-928-6226', fax: '416-928-6227', specialty: 'Ophthalmology', services: ['Cataract Surgery', 'Glaucoma Clinic', 'Retina Clinic', 'Laser Vision'], specialist: 'Dr. Amy Chen', waitTime: '10–14 weeks', acceptingReferrals: true },
  // ENT
  { facility: 'Toronto ENT Associates', address: '55 Wellesley St W, Toronto, ON M5S 1B1', phone: '416-920-4466', fax: '416-920-4467', specialty: 'ENT (Otolaryngology)', services: ['Sinus Surgery', 'Hearing Loss', 'Tonsillectomy', 'Head & Neck'], specialist: 'Dr. Patricia Lee', waitTime: '8–12 weeks', acceptingReferrals: true },
  // General Surgery
  { facility: 'Women\'s College Hospital Surgery', address: '76 Grenville St, Toronto, ON M5S 1B2', phone: '416-323-6400', fax: '416-323-6401', specialty: 'General Surgery', services: ['Hernia Repair', 'Appendectomy', 'Gallbladder Surgery', 'Breast Surgery'], specialist: 'Dr. Nathan Brooks', waitTime: '6–10 weeks', acceptingReferrals: true },
];

const DEMO_AREAS = ['North', 'East', 'West', 'Central'];

function deriveDemoPhone(seedIndex, variantIndex) {
  const block = 600 + (seedIndex % 200);
  const line = 1000 + ((seedIndex * 17 + variantIndex * 29) % 9000);
  return `647-${String(block).padStart(3, '0')}-${String(line).padStart(4, '0')}`;
}

function deriveDemoFax(seedIndex, variantIndex) {
  const block = 700 + (seedIndex % 200);
  const line = 1000 + ((seedIndex * 19 + variantIndex * 31) % 9000);
  return `647-${String(block).padStart(3, '0')}-${String(line).padStart(4, '0')}`;
}

function buildExpandedSpecialists(seedRows) {
  const expanded = [...seedRows];

  seedRows.forEach((row, seedIndex) => {
    DEMO_AREAS.forEach((area, variantIndex) => {
      expanded.push({
        ...row,
        facility: `${row.facility} (${area})`,
        specialist: `${row.specialist} - ${area} Clinic`,
        address: `${row.address}, Suite ${120 + seedIndex + variantIndex}`,
        phone: deriveDemoPhone(seedIndex, variantIndex),
        fax: deriveDemoFax(seedIndex, variantIndex),
        acceptingReferrals: variantIndex % 3 !== 2,
      });
    });
  });

  return expanded;
}

const STATIC_SPECIALISTS = buildExpandedSpecialists(STATIC_SPECIALISTS_BASE);

const SPECIALTY_KEYWORDS = {
  cardiology: ['cardiology', 'cardiac', 'heart'],
  dermatology: ['dermatology', 'skin', 'derma'],
  endocrinology: ['endocrinology', 'diabetes', 'thyroid', 'endocrine'],
  gastroenterology: ['gastroenterology', 'gastro', 'digestive', 'colon', 'bowel'],
  'mental health': ['mental health', 'mental', 'psychology', 'anxiety', 'depression', 'counselling'],
  neurology: ['neurology', 'neuro', 'epilepsy', 'migraine', 'ms '],
  orthopedic: ['orthopedic', 'ortho', 'bone', 'joint', 'spine'],
  physiotherapy: ['physiotherapy', 'physio', 'rehabilitation', 'rehab'],
  psychiatry: ['psychiatry', 'psychiatrist'],
  respirology: ['respirology', 'respiratory', 'asthma', 'copd', 'lung'],
  rheumatology: ['rheumatology', 'arthritis', 'lupus'],
  urology: ['urology', 'urological', 'prostate', 'bladder', 'kidney'],
  ophthalmology: ['ophthalmology', 'eye', 'vision', 'cataract', 'glaucoma'],
  ent: ['ent', 'otolaryngology', 'ear', 'nose', 'throat', 'sinus'],
  'general surgery': ['general surgery', 'surgery', 'hernia', 'appendix'],
};

function getStaticSpecialists(filter = '') {
  if (!filter) return STATIC_SPECIALISTS;

  const lc = filter.toLowerCase();

  // Check if filter matches a specialty keyword group
  for (const [, keywords] of Object.entries(SPECIALTY_KEYWORDS)) {
    if (keywords.some((k) => lc.includes(k) || k.includes(lc))) {
      return STATIC_SPECIALISTS.filter((s) =>
        keywords.some((k) => s.specialty.toLowerCase().includes(k) || k.includes(s.specialty.toLowerCase()))
      );
    }
  }

  // Generic text search across all fields
  return STATIC_SPECIALISTS.filter((s) =>
    [s.facility, s.specialty, ...s.services, s.specialist]
      .some((field) => field.toLowerCase().includes(lc))
  );
}

function getSpecialtyList() {
  const seen = new Set();
  return STATIC_SPECIALISTS
    .map((s) => s.specialty)
    .filter((sp) => { if (seen.has(sp)) return false; seen.add(sp); return true; });
}

function normalizeFhirHealthcareService(bundle) {
  const entries = Array.isArray(bundle?.entry) ? bundle.entry : [];
  return entries
    .map((e) => e?.resource)
    .filter((r) => r && r.resourceType === 'HealthcareService')
    .map((svc) => {
      const specialty = svc.specialty?.[0]?.coding?.[0]?.display || svc.type?.[0]?.coding?.[0]?.display || 'Specialist Service';
      const serviceNames = (svc.type || [])
        .flatMap((t) => t.coding || [])
        .map((c) => c.display)
        .filter(Boolean);
      const telecomPhone = (svc.telecom || []).find((t) => t.system === 'phone')?.value || '';
      const telecomFax = (svc.telecom || []).find((t) => t.system === 'fax')?.value || '';

      return {
        facility: svc.name || 'Unknown Facility',
        address: 'Address not provided',
        phone: telecomPhone || 'N/A',
        fax: telecomFax || '',
        specialty,
        services: serviceNames.length ? serviceNames : ['General Consultation'],
        specialist: svc.providedBy?.display || 'Not specified',
        waitTime: 'N/A',
        acceptingReferrals: true,
      };
    });
}

function normalizeHsApiResponse(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

module.exports = { getHealthServices, getHealthServicesLive, getStaticSpecialists, getSpecialtyList };
