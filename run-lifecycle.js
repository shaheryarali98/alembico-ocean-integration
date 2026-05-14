/**
 * run-lifecycle.js
 * Simulates the complete referral lifecycle via webhooks.
 * Usage: node run-lifecycle.js <referralId>
 */
const https = require('https');

const refId = process.argv[2] || 'd2c8b86f-fa4d-4305-8696-59d1dc1ae021';
const HOST = 'dev.alembico.com';
const PATH = '/fhir/$process-messages';

const REFERRAL_FORM_TEXT = [
  'Reason for Referral: Cardiology consult for chest pain and exertional dyspnea.',
  'Diagnosis: Suspected stable angina; rule out ischemic heart disease.',
  'History: Chest Pain; Shortness of Breath; History of MI/Stroke; Palpitations; Heart Murmur; Dizziness / Lightheadedness; Syncope; High BP; High Cholesterol; Diabetes; Abnormal ECG.',
  'Requested Tests: Echocardiography; ECG; Stress Test; Stress Echo; Holter Monitoring 24-hour; Holter Monitoring 48-hour; Holter Monitoring 72-hour; Loop Monitoring; Ambulatory Blood Pressure Monitor 24-hour; Ambulatory Blood Pressure Monitor 48-hour.',
  'Requested Consultations: First Available; Cardiologist: Any available cardiologist.',
  'Personal Health Information that is medically relevant has not been disclosed at the request of the patient.'
].join('\n');

function sendWebhook(eventCode, entries) {
  return new Promise((resolve, reject) => {
    const bundle = {
      resourceType: 'Bundle',
      type: 'message',
      entry: [
        {
          resource: {
            resourceType: 'MessageHeader',
            extension: [{
              url: 'http://ehealthontario.ca/fhir/StructureDefinition/ext-referral-identifier',
              valueIdentifier: { system: 'https://test.cognisantmd.com', value: refId }
            }],
            eventCoding: { code: eventCode },
            destination: [{ name: 'TRC Cardiology', endpoint: `https://${HOST}/fhir/$process-messages` }],
            source: { endpoint: 'https://test.cognisantmd.com' }
          }
        },
        ...entries
      ]
    };

    const body = JSON.stringify(bundle);
    const opts = {
      hostname: HOST,
      path: PATH,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    };

    const req = https.request(opts, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: JSON.parse(data) }); }
        catch (e) { resolve({ statusCode: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function run() {
  console.log('Running full lifecycle for referral:', refId);
  console.log('');

  let r;

  // Step 0: SEED — send full patient + referral data (simulates original Ocean notify-add-service-request)
  r = await sendWebhook('notify-add-service-request', [
    {
      resource: {
        resourceType: 'Patient',
        name: [{ use: 'official', text: 'ali shaheryar', family: 'shaheryar', given: ['ali'] }],
        birthDate: '1990-01-15',
        gender: 'male',
        identifier: [
          { system: 'https://fhir.infoway-inforoute.ca/NamingSystem/ca-on-patient-hcn', value: '1234567890' },
          { type: { coding: [{ code: 'MR' }] }, system: 'https://test.cognisantmd.com/svc/fhir/v1/NamingSystem/id-external-patient-reference', value: 'patient-1' }
        ],
        telecom: [{ system: 'phone', value: '416-555-1234' }, { system: 'email', value: 'shaheryarali446@gmail.com' }],
        address: [{ line: ['123 Main Street'], city: 'Toronto', state: 'ON', postalCode: 'M5V 1A1' }]
      }
    },
    {
      resource: {
        resourceType: 'ServiceRequest',
        identifier: [{ system: 'https://test.cognisantmd.com/svc/fhir/v1/NamingSystem/id-ereferral-reference', value: refId }],
        status: 'active',
        intent: 'proposal',
        category: [{ coding: [{ system: 'http://snomed.info/sct', code: '310036006', display: 'CARDIOLOGY_SERVICES' }] }],
        priority: 'routine',
        authoredOn: new Date().toISOString(),
        note: [{ text: REFERRAL_FORM_TEXT }]
      }
    },
    {
      resource: {
        resourceType: 'Practitioner',
        name: [{ family: 'Ali', given: ['Shaheryar'] }]
      }
    },
    {
      resource: {
        resourceType: 'DocumentReference',
        identifier: [{ system: 'https://test.cognisantmd.com/svc/fhir/v1/NamingSystem/id-ereferral-reference', value: refId }],
        status: 'current',
        content: [{
          attachment: {
            contentType: 'application/pdf',
            url: `https://test.cognisantmd.com/svc/fhir/v1/ServiceRequest/${refId}/$letter`,
            title: 'ali-shaheryar-cardiology.pdf'
          }
        }]
      }
    }
  ]);
  console.log(`0. SEEDED      HTTP ${r.statusCode}:`, JSON.stringify(r.body));

  // Step 1: ACCEPTED
  r = await sendWebhook('notify-update-status', [{
    resource: { resourceType: 'Task', status: 'accepted', businessStatus: { coding: [{ display: 'Accepted' }] } }
  }]);
  console.log(`1. ACCEPTED    HTTP ${r.statusCode}:`, JSON.stringify(r.body));

  // Step 2: SCHEDULED
  r = await sendWebhook('notify-add-appointment', [{
    resource: {
      resourceType: 'Appointment',
      status: 'booked',
      start: '2026-05-15T10:00:00-04:00',
      end: '2026-05-15T10:30:00-04:00',
      description: 'Initial Consultation - Cardiology'
    }
  }]);
  console.log(`2. SCHEDULED   HTTP ${r.statusCode}:`, JSON.stringify(r.body));

  // Step 3: COMPLETED
  r = await sendWebhook('notify-update-status', [{
    resource: { resourceType: 'Task', status: 'completed', businessStatus: { coding: [{ display: 'Completed' }] } }
  }]);
  console.log(`3. COMPLETED   HTTP ${r.statusCode}:`, JSON.stringify(r.body));

  console.log('\nChecking final status...');
  https.get(`https://${HOST}/api/referrals/${refId}`, (res) => {
    let d = '';
    res.on('data', c => { d += c; });
    res.on('end', () => {
      const ref = JSON.parse(d);
      console.log('Final status :', ref.status);
      console.log('Patient      :', ref.patientName);
      console.log('Specialist   :', ref.specialistName || '(none stored)');
      console.log('Appointment  :', ref.appointmentStart || '(none)');
      console.log('Letter URL   :', ref.oceanLetterUrl || '(none)');
      console.log('History:');
      (ref.statusHistory || []).forEach(h =>
        console.log('  -', h.status.padEnd(25), new Date(h.timestamp).toLocaleString())
      );
    });
  }).on('error', console.error);
}

run().catch(console.error);

