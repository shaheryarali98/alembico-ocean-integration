/**
 * services/fhirService.js
 * ───────────────────────
 * FHIR R4 resource builders for CapabilityStatement, Patient, and $everything.
 * Returns Ontario eReferral-compliant FHIR resources.
 */

const config = require('../config');

// ── Hardcoded test patient data (will come from Alembico DB in production) ──

function makePatient({ id, hcn, hcnVersion, mrn, firstName, lastName, gender, dob,
  phone, homePhone, email, address, city, province, postal,
  language = 'en', interpreterRequired = false }) {
  // Build telecom list — always include mobile + email, add home phone if provided
  const telecom = [
    { system: 'phone', value: phone, use: 'mobile' },
    { system: 'email', value: email, use: 'home' },
  ];
  if (homePhone) telecom.push({ system: 'phone', value: homePhone, use: 'home' });

  return {
    resourceType: 'Patient',
    id,
    meta: {
      profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-Patient|1.0.0'],
    },
    extension: [
      {
        // HCN version code (Ontario health card version letter pair e.g. "JK")
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-id-health-card-version-code',
        valueString: hcnVersion || 'JK',
      },
      {
        // Standard FHIR extension: does patient need an interpreter?
        url: 'http://hl7.org/fhir/StructureDefinition/patient-interpreterRequired',
        valueBoolean: interpreterRequired,
      },
    ],
    identifier: [
      {
        use: 'official',
        type: { coding: [{ system: 'http://hl7.org/fhir/v2/0203', code: 'JHN', display: 'Jurisdictional health number (Canada)' }] },
        system: 'https://fhir.infoway-inforoute.ca/NamingSystem/ca-on-patient-hcn',
        value: hcn,
      },
      {
        type: { coding: [{ system: 'http://hl7.org/fhir/v2/0203', code: 'MR', display: 'Medical record number' }] },
        system: `https://${config.domain}/fhir/NamingSystem/id-external-patient-reference`,
        value: mrn,
      },
    ],
    active: true,
    name: [{ use: 'official', text: `${firstName} ${lastName}`, family: lastName, given: [firstName] }],
    telecom,
    gender,
    birthDate: dob,
    deceasedBoolean: false,
    address: [{ use: 'home', type: 'postal', line: [address], city, state: province, postalCode: postal }],
    // Preferred language — Ocean uses this to show the form in the correct language
    communication: [{
      language: {
        coding: [{ system: 'urn:ietf:bcp:47', code: language }],
        text: language === 'fr' ? 'French' : 'English',
      },
      preferred: true,
    }],
  };
}

const TEST_PATIENTS = {
  'patient-1': makePatient({
    id: 'patient-1', hcn: '1234567890', hcnVersion: 'JK', mrn: 'ALB-001',
    firstName: 'Jane', lastName: 'Doe', gender: 'female', dob: '1990-01-15',
    phone: '416-555-1234', homePhone: '416-555-5678', email: 'jane.doe@example.com',
    address: '123 Main Street', city: 'Toronto', province: 'ON', postal: 'M5V 1A1',
    language: 'en', interpreterRequired: false,
  }),
  'patient-2': makePatient({
    id: 'patient-2', hcn: '9876543210', hcnVersion: 'AB', mrn: 'ALB-002',
    firstName: 'Ali', lastName: 'Shaheryar', gender: 'male', dob: '1985-07-22',
    phone: '647-555-9100', homePhone: '647-555-2200', email: 'ali.shaheryar@example.com',
    address: '456 King Street West', city: 'Toronto', province: 'ON', postal: 'M5V 1K4',
    language: 'en', interpreterRequired: false,
  }),
  'patient-3': makePatient({
    id: 'patient-3', hcn: '5551234567', hcnVersion: 'EF', mrn: 'ALB-003',
    firstName: 'Sara', lastName: 'Ahmed', gender: 'female', dob: '1978-03-10',
    phone: '905-555-4422', homePhone: '905-555-8844', email: 'sara.ahmed@example.com',
    address: '789 Yonge Street', city: 'Mississauga', province: 'ON', postal: 'L5B 2C2',
    language: 'fr', interpreterRequired: true,
  }),
};

/**
 * Returns list of all patients (summary form for patient selector UI).
 */
function listPatients() {
  return Object.values(TEST_PATIENTS).map((p) => ({
    id: p.id,
    name: p.name[0].text,
    dob: p.birthDate,
    gender: p.gender,
    mrn: p.identifier.find((i) => i.type?.coding?.[0]?.code === 'MR')?.value,
    phone: p.telecom.find((t) => t.system === 'phone')?.value,
  }));
}

/**
 * Returns a minimal FHIR CapabilityStatement (R4).
 */
function getCapabilityStatement() {
  return {
    resourceType: 'CapabilityStatement',
    status: 'active',
    date: new Date().toISOString(),
    kind: 'instance',
    fhirVersion: '4.0.1',
    format: ['json'],
    rest: [
      {
        mode: 'server',
        security: {
          extension: [
            {
              url: 'http://fhir-registry.smarthealthit.org/StructureDefinition/oauth-uris',
              extension: [
                { url: 'authorize', valueUri: `${config.baseUrl}/authorize` },
                { url: 'token', valueUri: `${config.baseUrl}/token` },
              ],
            },
          ],
          service: [
            {
              coding: [
                {
                  system: 'http://hl7.org/fhir/restful-security-service',
                  code: 'SMART-on-FHIR',
                },
              ],
              text: 'SMART on FHIR',
            },
          ],
        },
        resource: [
          {
            type: 'Patient',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            operation: [
              { name: 'everything', definition: 'http://hl7.org/fhir/OperationDefinition/Patient-everything' },
            ],
          },
          {
            type: 'Condition',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            searchParam: [{ name: 'patient', type: 'reference' }, { name: 'category', type: 'token' }],
          },
          {
            type: 'MedicationStatement',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            searchParam: [{ name: 'patient', type: 'reference' }, { name: 'status', type: 'token' }],
          },
          {
            type: 'AllergyIntolerance',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            searchParam: [{ name: 'patient', type: 'reference' }],
          },
          {
            type: 'FamilyMemberHistory',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            searchParam: [{ name: 'patient', type: 'reference' }],
          },
          {
            type: 'Observation',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            searchParam: [{ name: 'patient', type: 'reference' }, { name: 'category', type: 'token' }],
          },
          {
            type: 'Immunization',
            interaction: [{ code: 'read' }, { code: 'search-type' }],
            searchParam: [{ name: 'patient', type: 'reference' }],
          },
          {
            type: 'ServiceRequest',
            interaction: [{ code: 'read' }],
          },
        ],
      },
    ],
  };
}

/**
 * Returns a FHIR Patient resource for the given id.
 */
function getPatientById(id) {
  const patient = TEST_PATIENTS[id];
  if (patient) return patient;

  // Return a generic patient for unknown IDs
  return {
    resourceType: 'Patient',
    id,
    meta: { versionId: '1', lastUpdated: new Date().toISOString() },
    active: true,
    name: [{ use: 'official', family: 'Unknown', given: ['Patient'] }],
    gender: 'unknown',
    birthDate: '2000-01-01',
  };
}

// ── Per-patient clinical data ─────────────────────────────────────────────────
// Each patient has unique conditions, medications, allergies, and family history.
// This data is returned by GET /fhir/Patient/:id/$everything and is used by
// Ocean to auto-fill the referral form (cumulative patient profile section).

const CLINICAL_DATA = {
  'patient-1': {
    conditions: [
      { id: 'p1-cond-1', code: '73211009',  display: 'Diabetes mellitus type 2',  onset: '2018-06-15' },
      { id: 'p1-cond-2', code: '38341003',  display: 'Hypertension',               onset: '2020-03-10' },
      { id: 'p1-cond-3', code: '22298006',  display: 'Ischemic heart disease',     onset: '2024-01-20' },
    ],
    medications: [
      { id: 'p1-med-1', rxnorm: '860975', display: 'Metformin 500mg',   dosageText: 'Metformin 500mg twice daily with meals',  started: '2018-06-15' },
      { id: 'p1-med-2', rxnorm: '197361', display: 'Amlodipine 5mg',   dosageText: 'Amlodipine 5mg once daily',               started: '2020-03-10' },
      { id: 'p1-med-3', rxnorm: '41493',  display: 'Ramipril 10mg',    dosageText: 'Ramipril 10mg once daily at bedtime',      started: '2024-01-20' },
    ],
    allergies: [
      { id: 'p1-allergy-1', code: '91936005',  display: 'Penicillin', category: 'medication', reaction: 'Rash',             severity: 'moderate' },
      { id: 'p1-allergy-2', code: '372687004', display: 'Aspirin',    category: 'medication', reaction: 'Gastric bleeding', severity: 'severe'   },
    ],
    familyHistory: [
      { id: 'p1-fmh-1', relation: 'FTH', display: 'father', condition: '22298006', conditionText: 'Myocardial infarction (Heart attack)' },
      { id: 'p1-fmh-2', relation: 'MTH', display: 'mother', condition: '73211009', conditionText: 'Diabetes mellitus type 2' },
    ],
    vitals: [
      { id: 'p1-obs-bp',     loinc: '55284-4', display: 'Blood Pressure',  systolic: 138, diastolic: 86,        date: '2025-11-15' },
      { id: 'p1-obs-weight', loinc: '29463-7', display: 'Body Weight',     value: 82,  unit: 'kg',              date: '2025-11-15' },
      { id: 'p1-obs-height', loinc: '8302-2',  display: 'Body Height',     value: 168, unit: 'cm',              date: '2025-11-15' },
      { id: 'p1-obs-bmi',    loinc: '39156-5', display: 'Body Mass Index', value: 29.1, unit: 'kg/m2',          date: '2025-11-15' },
    ],
    immunizations: [
      { id: 'p1-imm-1', cvx: '88',  display: 'Influenza vaccine',       date: '2025-10-01' },
      { id: 'p1-imm-2', cvx: '213', display: 'COVID-19 mRNA vaccine',   date: '2023-09-15' },
    ],
  },
  'patient-2': {
    conditions: [
      { id: 'p2-cond-1', code: '279039007', display: 'Low back pain (chronic)', onset: '2021-04-10' },
      { id: 'p2-cond-2', code: '197480006', display: 'Anxiety disorder',        onset: '2022-09-05' },
      { id: 'p2-cond-3', code: '40956001',  display: 'Sciatica',                onset: '2023-02-14' },
    ],
    medications: [
      { id: 'p2-med-1', rxnorm: '41493',  display: 'Naproxen 500mg',      dosageText: 'Naproxen 500mg twice daily with food',    started: '2021-04-10' },
      { id: 'p2-med-2', rxnorm: '596926', display: 'Escitalopram 10mg',   dosageText: 'Escitalopram 10mg once daily in morning', started: '2022-09-05' },
      { id: 'p2-med-3', rxnorm: '596927', display: 'Pregabalin 75mg',     dosageText: 'Pregabalin 75mg twice daily',             started: '2023-02-14' },
    ],
    allergies: [
      { id: 'p2-allergy-1', code: '372687004', display: 'Codeine', category: 'medication', reaction: 'Nausea and vomiting', severity: 'mild' },
    ],
    familyHistory: [
      { id: 'p2-fmh-1', relation: 'FTH', display: 'father', condition: '44054006', conditionText: 'Diabetes mellitus type 2' },
      { id: 'p2-fmh-2', relation: 'MTH', display: 'mother', condition: '279039007', conditionText: 'Chronic low back pain' },
    ],
    vitals: [
      { id: 'p2-obs-bp',     loinc: '55284-4', display: 'Blood Pressure',  systolic: 122, diastolic: 78, date: '2025-10-20' },
      { id: 'p2-obs-weight', loinc: '29463-7', display: 'Body Weight',     value: 91,  unit: 'kg',       date: '2025-10-20' },
      { id: 'p2-obs-height', loinc: '8302-2',  display: 'Body Height',     value: 178, unit: 'cm',       date: '2025-10-20' },
    ],
    immunizations: [
      { id: 'p2-imm-1', cvx: '88',  display: 'Influenza vaccine',     date: '2025-10-15' },
    ],
  },
  'patient-3': {
    conditions: [
      { id: 'p3-cond-1', code: '195967001', display: 'Asthma (moderate persistent)',              onset: '2010-07-22' },
      { id: 'p3-cond-2', code: '235595009', display: 'Gastro-oesophageal reflux disease (GERD)', onset: '2019-11-03' },
      { id: 'p3-cond-3', code: '84757009',  display: 'Epilepsy',                                  onset: '2015-03-01' },
    ],
    medications: [
      { id: 'p3-med-1', rxnorm: '746763', display: 'Fluticasone/Salmeterol 250/50mcg inhaler', dosageText: 'Fluticasone/Salmeterol 250/50mcg inhaler 2 puffs twice daily', started: '2010-07-22' },
      { id: 'p3-med-2', rxnorm: '308460', display: 'Omeprazole 20mg',                          dosageText: 'Omeprazole 20mg once daily before breakfast',                 started: '2019-11-03' },
      { id: 'p3-med-3', rxnorm: '190376', display: 'Levetiracetam 500mg',                      dosageText: 'Levetiracetam 500mg twice daily',                            started: '2015-03-01' },
    ],
    allergies: [
      { id: 'p3-allergy-1', code: '387517004', display: 'Ibuprofen (NSAIDs)', category: 'medication', reaction: 'Bronchospasm', severity: 'severe'   },
      { id: 'p3-allergy-2', code: '372756006', display: 'Sulfonamides',       category: 'medication', reaction: 'Urticaria',    severity: 'moderate' },
    ],
    familyHistory: [
      { id: 'p3-fmh-1', relation: 'MTH', display: 'mother', condition: '195967001', conditionText: 'Asthma' },
      { id: 'p3-fmh-2', relation: 'SIS', display: 'sister', condition: '84757009',  conditionText: 'Epilepsy' },
    ],
    vitals: [
      { id: 'p3-obs-bp',     loinc: '55284-4', display: 'Blood Pressure',  systolic: 118, diastolic: 74, date: '2025-09-10' },
      { id: 'p3-obs-weight', loinc: '29463-7', display: 'Body Weight',     value: 63,  unit: 'kg',       date: '2025-09-10' },
      { id: 'p3-obs-height', loinc: '8302-2',  display: 'Body Height',     value: 162, unit: 'cm',       date: '2025-09-10' },
    ],
    immunizations: [
      { id: 'p3-imm-1', cvx: '88',  display: 'Influenza vaccine',     date: '2025-10-05' },
      { id: 'p3-imm-2', cvx: '213', display: 'COVID-19 mRNA vaccine', date: '2023-11-20' },
    ],
  },
};

/**
 * Returns a FHIR R4 Bundle for Patient/$everything.
 *
 * Ocean reads this bundle after SMART launch (when configured for $everything)
 * to auto-populate the referral form sections:
 *   - Condition           → Problem List / Diagnoses
 *   - MedicationStatement → Current Medications
 *   - AllergyIntolerance  → Allergies
 *   - FamilyMemberHistory → Family History
 *   - Observation         → Vitals / Lab Values
 *   - Immunization        → Immunizations
 */
function getPatientEverything(id) {
  const patient = getPatientById(id);
  const clinical = CLINICAL_DATA[id] || CLINICAL_DATA['patient-1'];
  const base = config.baseUrl;

  const entries = [
    { resource: patient, fullUrl: `${base}/fhir/Patient/${id}` },

    // ── Conditions (Problem List) ─────────────────────────
    ...clinical.conditions.map((c) => ({
      fullUrl: `${base}/fhir/Condition/${c.id}`,
      resource: {
        resourceType: 'Condition',
        id: c.id,
        meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-Condition|1.0.0'] },
        clinicalStatus: {
          coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active' }],
        },
        verificationStatus: {
          coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-ver-status', code: 'confirmed' }],
        },
        category: [{
          coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'problem-list-item', display: 'Problem List Item' }],
        }],
        code: {
          coding: [{ system: 'http://snomed.info/sct', code: c.code, display: c.display }],
          text: c.display,
        },
        subject: { reference: `Patient/${id}` },
        onsetDateTime: c.onset,
        recordedDate: c.onset,
      },
    })),

    // ── Medications ───────────────────────────────────────
    ...clinical.medications.map((m) => ({
      fullUrl: `${base}/fhir/MedicationStatement/${m.id}`,
      resource: {
        resourceType: 'MedicationStatement',
        id: m.id,
        meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-MedicationStatement|1.0.0'] },
        status: 'active',
        medicationCodeableConcept: {
          coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: m.rxnorm, display: m.display }],
          text: m.display,
        },
        subject: { reference: `Patient/${id}` },
        effectivePeriod: { start: m.started },
        dateAsserted: m.started,
        dosage: [{
          text: m.dosageText || m.display,
          timing: { repeat: { frequency: 1, period: 1, periodUnit: 'd' } },
          route: { coding: [{ system: 'http://snomed.info/sct', code: '26643006', display: 'Oral route' }] },
        }],
      },
    })),

    // ── Allergies ─────────────────────────────────────────
    ...clinical.allergies.map((a) => ({
      fullUrl: `${base}/fhir/AllergyIntolerance/${a.id}`,
      resource: {
        resourceType: 'AllergyIntolerance',
        id: a.id,
        meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-AllergyIntolerance|1.0.0'] },
        clinicalStatus: {
          coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', code: 'active' }],
        },
        verificationStatus: {
          coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-verification', code: 'confirmed' }],
        },
        type: 'allergy',
        category: [a.category || 'medication'],
        criticality: a.severity === 'severe' ? 'high' : a.severity === 'moderate' ? 'low' : 'unable-to-assess',
        code: {
          coding: [{ system: 'http://snomed.info/sct', code: a.code, display: a.display }],
          text: a.display,
        },
        patient: { reference: `Patient/${id}` },
        reaction: [{
          manifestation: [{ coding: [{ display: a.reaction }], text: a.reaction }],
          severity: a.severity,
        }],
      },
    })),

    // ── Family History ────────────────────────────────────
    ...clinical.familyHistory.map((f) => ({
      fullUrl: `${base}/fhir/FamilyMemberHistory/${f.id}`,
      resource: {
        resourceType: 'FamilyMemberHistory',
        id: f.id,
        meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-FamilyMemberHistory|1.0.0'] },
        status: 'completed',
        patient: { reference: `Patient/${id}` },
        relationship: {
          coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-RoleCode', code: f.relation, display: f.display }],
          text: f.display,
        },
        condition: [{
          code: {
            coding: [{ system: 'http://snomed.info/sct', code: f.condition, display: f.conditionText }],
            text: f.conditionText,
          },
        }],
      },
    })),

    // ── Vitals / Observations ─────────────────────────────
    ...(clinical.vitals || []).map((v) => ({
      fullUrl: `${base}/fhir/Observation/${v.id}`,
      resource: v.loinc === '55284-4'
        ? {
          resourceType: 'Observation',
          id: v.id,
          meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-Observation-Vital-Signs|1.0.0'] },
          status: 'final',
          category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
          code: { coding: [{ system: 'http://loinc.org', code: v.loinc, display: v.display }], text: v.display },
          subject: { reference: `Patient/${id}` },
          effectiveDateTime: v.date,
          component: [
            {
              code: { coding: [{ system: 'http://loinc.org', code: '8480-6', display: 'Systolic Blood Pressure' }] },
              valueQuantity: { value: v.systolic, unit: 'mmHg', system: 'http://unitsofmeasure.org', code: 'mm[Hg]' },
            },
            {
              code: { coding: [{ system: 'http://loinc.org', code: '8462-4', display: 'Diastolic Blood Pressure' }] },
              valueQuantity: { value: v.diastolic, unit: 'mmHg', system: 'http://unitsofmeasure.org', code: 'mm[Hg]' },
            },
          ],
        }
        : {
          resourceType: 'Observation',
          id: v.id,
          meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-Observation-Vital-Signs|1.0.0'] },
          status: 'final',
          category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
          code: { coding: [{ system: 'http://loinc.org', code: v.loinc, display: v.display }], text: v.display },
          subject: { reference: `Patient/${id}` },
          effectiveDateTime: v.date,
          valueQuantity: { value: v.value, unit: v.unit, system: 'http://unitsofmeasure.org', code: v.unit },
        },
    })),

    // ── Immunizations ─────────────────────────────────────
    ...(clinical.immunizations || []).map((i) => ({
      fullUrl: `${base}/fhir/Immunization/${i.id}`,
      resource: {
        resourceType: 'Immunization',
        id: i.id,
        meta: { profile: ['http://ehealthontario.ca/fhir/StructureDefinition/ca-on-eReferral-profile-Immunization|1.0.0'] },
        status: 'completed',
        vaccineCode: {
          coding: [{ system: 'http://hl7.org/fhir/sid/cvx', code: i.cvx, display: i.display }],
          text: i.display,
        },
        patient: { reference: `Patient/${id}` },
        occurrenceDateTime: i.date,
        primarySource: true,
      },
    })),
  ];

  const now = new Date().toISOString();
  return {
    resourceType: 'Bundle',
    id: `everything-${id}-${Date.now()}`,
    meta: { lastUpdated: now },
    type: 'searchset',
    total: entries.length,
    link: [{ relation: 'self', url: `${base}/fhir/Patient/${id}/$everything` }],
    entry: entries.map((e) => ({ ...e, search: { mode: 'match' } })),
  };
}

// ── Draft ServiceRequests (pre-fill Ocean referral form on new referral launch) ──
// The note text uses Ocean's pipe/semicolon format so each field maps to the form.

const DRAFT_SERVICE_REQUESTS = {
  'draft-sr-patient-1': {
    resourceType: 'ServiceRequest',
    id: 'draft-sr-patient-1',
    status: 'draft',
    intent: 'proposal',
    subject: { reference: 'Patient/patient-1' },
    category: [{ coding: [{ system: 'http://snomed.info/sct', code: '306206005', display: 'Referral to cardiologist' }], text: 'Cardiology' }],
    reasonCode: [{ text: 'Cardiology consult for chest pain and exertional dyspnea.' }],
    note: [{ text: [
      'Reason for Referral: Cardiology consult for chest pain and exertional dyspnea.',
      'Diagnosis: Suspected stable angina; rule out ischemic heart disease.',
      'History: Chest Pain; Shortness of Breath; History of MI/Stroke; Palpitations; Heart Murmur; High BP; High Cholesterol; Abnormal ECG',
      'Requested Tests: Echocardiography; ECG; Stress Test; Stress Echo; Holter Monitoring 24-hour',
      'Requested Consultations: First Available; Cardiologist: Any available cardiologist.',
      'Personal Health Information that is medically relevant has not been disclosed at the request of the patient.',
    ].join('\n') }],
  },
  'draft-sr-patient-2': {
    resourceType: 'ServiceRequest',
    id: 'draft-sr-patient-2',
    status: 'draft',
    intent: 'proposal',
    subject: { reference: 'Patient/patient-2' },
    category: [{ coding: [{ system: 'http://snomed.info/sct', code: '306176007', display: 'Referral to orthopaedic surgeon' }], text: 'Orthopedics' }],
    reasonCode: [{ text: 'Orthopedics consult for chronic low back pain and sciatica unresponsive to conservative management.' }],
    note: [{ text: [
      'Reason for Referral: Orthopedics consult for chronic low back pain with sciatica unresponsive to conservative management.',
      'Diagnosis: Chronic low back pain; Sciatica; Anxiety disorder.',
      'History: Back Pain; Leg Pain; Numbness/Tingling; Weakness',
      'Requested Tests: MRI Lumbar Spine; X-Ray Lumbar Spine; EMG/Nerve Conduction Study',
      'Requested Consultations: First Available; Orthopedic Surgeon: Any available.',
      'Personal Health Information that is medically relevant has not been disclosed at the request of the patient.',
    ].join('\n') }],
  },
  'draft-sr-patient-3': {
    resourceType: 'ServiceRequest',
    id: 'draft-sr-patient-3',
    status: 'draft',
    intent: 'proposal',
    subject: { reference: 'Patient/patient-3' },
    category: [{ coding: [{ system: 'http://snomed.info/sct', code: '3457005', display: 'Patient referral' }], text: 'Respirology' }],
    reasonCode: [{ text: 'Respirology consult for poorly controlled asthma.' }],
    note: [{ text: [
      'Reason for Referral: Respirology consult for poorly controlled asthma and recurrent exacerbations.',
      'Diagnosis: Moderate persistent asthma; recurrent bronchospasm.',
      'History: Shortness of Breath; High BP',
      'Requested Tests: Spirometry; Chest X-Ray; Peak Flow Monitoring',
      'Requested Consultations: First Available; Respirologist: Any available respirologist.',
      'Personal Health Information that is medically relevant has not been disclosed at the request of the patient.',
    ].join('\n') }],
  },
};

/**
 * Returns a draft ServiceRequest for pre-filling the Ocean referral form.
 */
function getServiceRequestById(id) {
  return DRAFT_SERVICE_REQUESTS[id] || null;
}

/**
 * Returns a structured clinical summary for a patient — used by the encounter
 * page to preview what Ocean will auto-fill from the $everything bundle.
 */
function getClinicalSummary(patientId) {
  const clinical = CLINICAL_DATA[patientId];
  if (!clinical) return null;
  return {
    conditions:     clinical.conditions     || [],
    medications:    clinical.medications    || [],
    allergies:      clinical.allergies      || [],
    familyHistory:  clinical.familyHistory  || [],
    vitals:         clinical.vitals         || [],
    immunizations:  clinical.immunizations  || [],
  };
}

// ── Superset ServiceRequest Builder ──────────────────────────────────────────
//
// Builds a fully-populated FHIR ServiceRequest that covers every field
// across all Ocean referral form specialties.
//
// FIELD → ALEMBICO DB MAPPING (placeholders show where to swap in real data):
//
//   patient.*             → patients table
//   clinical.conditions   → patient_diagnoses table
//   clinical.medications  → patient_medications table
//   clinical.allergies    → patient_allergies table
//   clinical.familyHistory→ patient_family_history table
//   referring.*           → physicians / users table (logged-in doctor)
//   encounter.*           → encounters table (current encounter)
//   specialty.*           → referral_orders table (physician selection)
//
// In production replace each {{PLACEHOLDER}} string with the real DB value.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Builds the Ocean note text block in the format Ocean's form parser expects.
 * Each line is "Label: value1; value2; value3"
 */
function buildNoteText({ specialty, reasonForReferral, diagnosis, history, medications, allergies, familyHistory, requestedTests, requestedConsultations, phiConsent }) {
  const lines = [];

  // ── Section 1: Reason ─────────────────────────────────
  // DB: encounters.chief_complaint + physician free text
  lines.push(`Reason for Referral: ${reasonForReferral}`);

  // ── Section 2: Diagnosis ──────────────────────────────
  // DB: patient_diagnoses → join(display, '; ')
  lines.push(`Diagnosis: ${diagnosis}`);

  // ── Section 3: History (symptoms checklist) ───────────
  // DB: patient_history + encounter_notes.history
  lines.push(`History: ${history}`);

  // ── Section 4: Medications ────────────────────────────
  // DB: patient_medications → join("drug dose freq", '; ')
  lines.push(`Medications: ${medications}`);

  // ── Section 5: Allergies ──────────────────────────────
  // DB: patient_allergies → join("allergen (reaction)", '; ')
  lines.push(`Allergies: ${allergies}`);

  // ── Section 6: Family History ─────────────────────────
  // DB: patient_family_history → join("relation: condition", '; ')
  lines.push(`Family History: ${familyHistory}`);

  // ── Section 7: Requested Tests (specialty-specific) ───
  // DB: referral_orders.requested_tests (physician selects from specialty checklist)
  lines.push(`Requested Tests: ${requestedTests}`);

  // ── Section 8: Requested Consultations ───────────────
  // DB: referral_orders.preferred_specialist or "First Available"
  lines.push(`Requested Consultations: ${requestedConsultations}`);

  // ── Section 9: PHI Consent ────────────────────────────
  // DB: patient_consent.phi_disclosed (boolean flag)
  lines.push(phiConsent
    ? 'Personal Health Information that is medically relevant has been disclosed with patient consent.'
    : 'Personal Health Information that is medically relevant has not been disclosed at the request of the patient.');

  return lines.join('\n');
}

/**
 * buildSupersetServiceRequest(patientId, options)
 *
 * Constructs the complete FHIR ServiceRequest superset payload for a patient.
 * Every field maps to an Alembico DB column — placeholders show the mapping.
 *
 * @param {string} patientId - e.g. 'patient-1'
 * @param {object} options   - override any field for specialty-specific builds
 * @returns {object} FHIR ServiceRequest resource
 */
function buildSupersetServiceRequest(patientId, options = {}) {
  const patient = TEST_PATIENTS[patientId];
  const clinical = CLINICAL_DATA[patientId] || { conditions: [], medications: [], allergies: [], familyHistory: [] };

  if (!patient) return null;

  // ── Auto-derive text arrays from clinical data ────────
  // In production these come directly from DB queries, not from hardcoded CLINICAL_DATA.

  // DB: patient_diagnoses.icd10_display or snomed_display
  const diagnosisText = clinical.conditions.length > 0
    ? clinical.conditions.map((c) => c.display).join('; ')
    : '{{patient_diagnoses.display}}';

  // DB: patient_medications → "DrugName Dose" joined
  const medicationsText = clinical.medications.length > 0
    ? clinical.medications.map((m) => m.display).join('; ')
    : '{{patient_medications.drug_name + dose}}';

  // DB: patient_allergies → "Allergen (Reaction, Severity)" joined
  const allergiesText = clinical.allergies.length > 0
    ? clinical.allergies.map((a) => `${a.display} (${a.reaction}, ${a.severity})`).join('; ')
    : 'No known drug allergies';

  // DB: patient_family_history → "Relation: Condition" joined
  const familyHistoryText = clinical.familyHistory.length > 0
    ? clinical.familyHistory.map((f) => `${f.display}: ${f.conditionText}`).join('; ')
    : '{{patient_family_history.relation}}: {{patient_family_history.condition}}';

  // Allow caller to override any section
  const specialty              = options.specialty              || '{{referral_orders.specialty}}';
  const specialtyCode          = options.specialtyCode          || '{{referral_orders.snomed_code}}';
  const reasonForReferral      = options.reasonForReferral      || '{{encounters.chief_complaint}} — physician referral note';
  const historyText            = options.history                || '{{encounter_notes.history}} / {{patient_history.symptoms}}';
  const requestedTests         = options.requestedTests         || '{{referral_orders.requested_tests}}';
  const requestedConsultations = options.requestedConsultations || 'First Available; {{referral_orders.preferred_specialist}}';
  const priority               = options.priority               || '{{referral_orders.urgency_flag}}';  // 'routine' | 'urgent' | 'asap' | 'stat'
  const phiConsent             = options.phiConsent !== undefined ? options.phiConsent : false; // DB: patient_consent.phi_disclosed

  // ── Referring Provider (logged-in physician) ──────────
  // DB: physicians.first_name, physicians.last_name, physicians.cpso_number,
  //     physicians.phone_clinic, physicians.fax_clinic, practices.name
  const referring = {
    name:      options.referringName     || '{{physicians.first_name}} {{physicians.last_name}}',
    cpso:      options.referringCpso     || '{{physicians.cpso_number}}',
    phone:     options.referringPhone    || '{{physicians.phone_clinic}}',
    fax:       options.referringFax      || '{{physicians.fax_clinic}}',
    clinic:    options.referringClinic   || '{{practices.name}}',
    address:   options.referringAddress  || '{{practices.address}}',
  };

  // ── Encounter context ─────────────────────────────────
  // DB: encounters.id, encounters.encounter_date, encounters.encounter_type
  const encounterId   = options.encounterId   || '{{encounters.id}}';
  const encounterDate = options.encounterDate || new Date().toISOString().split('T')[0];
  const encounterType = options.encounterType || '{{encounters.encounter_type}}';

  const noteText = buildNoteText({
    specialty,
    reasonForReferral,
    diagnosis: diagnosisText,
    history:   historyText,
    medications: medicationsText,
    allergies:   allergiesText,
    familyHistory: familyHistoryText,
    requestedTests,
    requestedConsultations,
    phiConsent,
  });

  return {
    resourceType: 'ServiceRequest',
    id: `superset-sr-${patientId}`,

    // ── STATUS / METADATA ──────────────────────────────
    // status: always 'draft' when pre-filling; Ocean changes it to 'active' on send
    status:      'draft',
    intent:      'proposal',
    authoredOn:  encounterDate,                       // DB: encounters.encounter_date
    priority,                                          // DB: referral_orders.urgency_flag

    // ── SUBJECT (patient) ──────────────────────────────
    // DB: patients.id
    subject: { reference: `Patient/${patientId}` },

    // ── SPECIALTY / SERVICE TYPE ───────────────────────
    // DB: referral_orders.specialty (e.g. CARDIOLOGY_SERVICES)
    category: [{
      coding: [{
        system: 'http://snomed.info/sct',
        code:    specialtyCode,
        display: specialty,
      }],
      text: specialty,
    }],

    // ── REASON FOR REFERRAL ────────────────────────────
    // DB: encounters.chief_complaint + referral_orders.reason_text
    reasonCode: [{ text: reasonForReferral }],

    // ── DIAGNOSIS (structured FHIR references) ─────────
    // DB: patient_diagnoses → Condition resources in $everything bundle
    reasonReference: clinical.conditions.map((c) => ({
      reference: `Condition/${c.id}`,
      display:   c.display,
    })),

    // ── SUPPORTING INFO (structured FHIR references) ───
    // DB: lab_results, imaging_reports, previous_consults → DocumentReference
    supportingInfo: [
      // Medications
      ...clinical.medications.map((m) => ({ reference: `MedicationStatement/${m.id}`, display: m.display })),
      // Allergies
      ...clinical.allergies.map((a) => ({ reference: `AllergyIntolerance/${a.id}`, display: a.display })),
      // Family History
      ...clinical.familyHistory.map((f) => ({ reference: `FamilyMemberHistory/${f.id}`, display: f.conditionText })),
    ],

    // ── REQUESTING PROVIDER ────────────────────────────
    // DB: physicians table (logged-in user)
    requester: {
      display: referring.name,   // DB: physicians.first_name + last_name
      // In production: reference: `Practitioner/{{physicians.id}}`
    },

    // ── ORDERED DETAIL (specialty-specific checklist) ──
    // DB: referral_orders.specialty_checklist (JSON array physician selected)
    orderDetail: [{
      coding: [{ display: specialty }],
      text: specialty,
    }],

    // ── ENCOUNTER CONTEXT ──────────────────────────────
    // DB: encounters.id
    encounter: {
      reference: `Encounter/${encounterId}`,  // DB: encounters.id
      display:   encounterType,               // DB: encounters.encounter_type
    },

    // ── PATIENT INSTRUCTIONS ──────────────────────────
    // DB: referral_orders.patient_instructions (free text field)
    patientInstruction: '{{referral_orders.patient_instructions}}',

    // ── LOCATION (preferred clinic) ───────────────────
    // DB: referral_orders.preferred_location_id → health_services table
    locationReference: [{
      display: '{{health_services.name}} — {{health_services.address}}',
      // In production: reference: `Location/{{health_services.id}}`
    }],

    // ── REFERRING PROVIDER EXTENSION ─────────────────
    // (Ontario eReferral profile fields beyond base FHIR)
    extension: [
      {
        // DB: physicians.cpso_number
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-referring-provider-cpso',
        valueString: referring.cpso,
      },
      {
        // DB: physicians.fax_clinic
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-referring-provider-fax',
        valueString: referring.fax,
      },
      {
        // DB: physicians.phone_clinic
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-referring-provider-phone',
        valueString: referring.phone,
      },
      {
        // DB: practices.name
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-referring-provider-clinic',
        valueString: referring.clinic,
      },
      {
        // DB: patients.preferred_language
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-patient-preferred-language',
        valueString: '{{patients.preferred_language}}',
      },
      {
        // DB: patients.interpreter_needed (boolean)
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-patient-interpreter-required',
        valueBoolean: false,  // DB: patients.interpreter_needed
      },
      {
        // DB: patient_consent.phi_disclosed
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-phi-consent',
        valueBoolean: phiConsent,
      },
      {
        // DB: referral_orders.copy_to_provider_id → physicians table
        url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-copy-to-provider',
        valueString: '{{physicians.name}} (copy-to)',
      },
    ],

    // ── NOTE (the main referral form text block) ───────
    // This is the primary payload Ocean uses to populate the form fields.
    // All sections are assembled from DB data above.
    note: [{ text: noteText }],

    // ── INSURANCE / BILLING ────────────────────────────
    // DB: patients.ohip_number, patients.ohip_version
    insurance: [{
      display: 'OHIP — {{patients.ohip_number}} ver {{patients.ohip_version}}',
    }],
  };
}

module.exports = {
  getCapabilityStatement,
  getPatientById,
  getPatientEverything,
  listPatients,
  getServiceRequestById,
  getClinicalSummary,
  buildSupersetServiceRequest,
  CLINICAL_DATA,
  TEST_PATIENTS,
};
