/**
 * controllers/referralController.js
 * ──────────────────────────────────
 * Handles incoming FHIR messages from Ocean (referral lifecycle).
 * Endpoint: POST /fhir/$process-messages
 *
 * Ocean sends these message types:
 * - add-service-request: new referral sent
 * - notify-update-service-request: referral data updated
 * - revoke-service-request: referral cancelled
 * - send-communication-from-requester: message from referring provider
 * - notify-add-service-request: copy of sent referral for records
 *
 * Referral lifecycle statuses:
 *   ordered → accepted → rejected → scheduled → no-show → completed → archived
 */

const store = require('../stores/authStore');
const email = require('../services/emailService');
const oceanService = require('../services/oceanService');
const fhirService = require('../services/fhirService');

/**
 * POST /fhir/$process-messages
 * Receives FHIR message bundles from Ocean.
 */
function processMessages(req, res) {
  const bundle = req.body;

  if (!bundle || bundle.resourceType !== 'Bundle') {
    return res.status(400).json({
      error: 'invalid_request',
      message: 'Expected a FHIR Bundle.',
    });
  }

  // Accept both 'message' and 'collection' bundle types (Ocean v0.11 uses 'message')
  if (bundle.type !== 'message' && bundle.type !== 'collection') {
    return res.status(400).json({
      error: 'invalid_request',
      message: `Unexpected bundle type: ${bundle.type}. Expected "message".`,
    });
  }

  // Extract MessageHeader (first entry)
  const entries = bundle.entry || [];
  const messageHeader = entries.find(
    (e) => e.resource && e.resource.resourceType === 'MessageHeader'
  );

  if (!messageHeader) {
    return res.status(400).json({
      error: 'invalid_request',
      message: 'MessageHeader resource not found in bundle.',
    });
  }

  const eventCode = messageHeader.resource.eventCoding?.code;
  console.log(`[REFERRAL] Received FHIR message: ${eventCode}`);

  // Extract key resources from the bundle
  const serviceRequest = findResource(entries, 'ServiceRequest');
  const patient = findResource(entries, 'Patient');
  const task = findResource(entries, 'Task');
  const appointment = findResource(entries, 'Appointment');
  const communication = findResource(entries, 'Communication');
  const practitioner = findResource(entries, 'Practitioner');

  // Get referral ID — Ocean v0.11 sends it in ext-referral-identifier as valueIdentifier.value
  const referralId =
    // ServiceRequest identifier with ereferral system
    serviceRequest?.identifier?.find((i) =>
      i.system?.includes('id-ereferral-reference')
    )?.value ||
    // MessageHeader ext-referral-identifier extension (valueIdentifier)
    messageHeader.resource.extension?.find(
      (e) => e.url === 'http://ehealthontario.ca/fhir/StructureDefinition/ext-referral-identifier'
    )?.valueIdentifier?.value ||
    // Fallback: focus reference (urn:uuid:<id>)
    messageHeader.resource.focus?.[0]?.reference?.replace('urn:uuid:', '') ||
    // Legacy fallback
    messageHeader.resource.extension?.find(
      (e) => e.url === 'http://ehealthontario.ca/fhir/StructureDefinition/ext-id-message-header'
    )?.valueString;

  if (!referralId) {
    return res.status(400).json({
      error: 'invalid_request',
      message: 'Could not determine referral ID from message.',
    });
  }

  // Process based on event code
  switch (eventCode) {
    case 'add-service-request':
    case 'notify-add-service-request':
      handleNewReferral(referralId, { serviceRequest, patient, task, practitioner, messageHeaderResource: messageHeader.resource, entries });
      break;

    case 'notify-update-service-request':
      handleReferralUpdate(referralId, { serviceRequest, patient, bundle });
      break;

    case 'notify-update-status':
      handleStatusUpdate(referralId, { task, serviceRequest, bundle });
      break;

    case 'notify-add-appointment':
      handleAppointmentAdd(referralId, { appointment, serviceRequest, bundle });
      break;

    case 'notify-update-appointment':
      handleAppointmentUpdate(referralId, { appointment, serviceRequest, bundle });
      break;

    case 'revoke-service-request':
      handleReferralRevoked(referralId, { serviceRequest, communication, bundle });
      break;

    case 'send-communication-from-requester':
    case 'send-communication-from-provider':
      handleCommunication(referralId, { communication, serviceRequest, bundle });
      break;

    default:
      console.log(`[REFERRAL] Unknown event code: ${eventCode}`);
  }

  // Return 200 OK per Ocean API spec
  res.status(200).json({ status: 'received', eventCode, referralId });
}

// ── Message Handlers ──────────────────────────────────

function handleNewReferral(referralId, { serviceRequest, patient, task, practitioner, messageHeaderResource, entries }) {
  const patientName = patient?.name?.[0]?.text ||
    `${patient?.name?.[0]?.given?.join(' ') || ''} ${patient?.name?.[0]?.family || ''}`.trim() ||
    'Unknown';

  const category = serviceRequest?.orderDetail?.[0]?.coding?.[0]?.display ||
    serviceRequest?.category?.[0]?.coding?.[0]?.display || 'General Referral';

  // Extract specialist name from MessageHeader destination
  const specialistName = messageHeaderResource?.destination?.[0]?.name || '';

  // Extract PDF letter URL from DocumentReference in the bundle
  const docRef = (entries || []).find((e) => e.resource?.resourceType === 'DocumentReference');
  const oceanLetterUrl = docRef?.resource?.content?.[0]?.attachment?.url || '';

  store.upsertReferral(referralId, {
    status: 'ordered',
    patientId: patient?.id,
    patientName,
    category,
    priority: serviceRequest?.priority || 'routine',
    requester: practitioner?.name?.[0]?.given?.[0] + ' ' + (practitioner?.name?.[0]?.family || ''),
    reason: extractReasonText(serviceRequest),
    authoredOn: serviceRequest?.authoredOn,
    serviceRequest,
    specialistName,
    oceanLetterUrl,
  });

  store.addNotification({
    referralId,
    type: 'new_referral',
    message: `New referral received: ${category} for ${patientName}`,
  });

  console.log(`[REFERRAL] New referral ${referralId}: ${category} for ${patientName}`);

  email.notifyNewReferral({ referralId, patientName, category, requester: practitioner?.name?.[0]?.given?.[0] + ' ' + (practitioner?.name?.[0]?.family || ''), reason: extractReasonText(serviceRequest) });
}

function handleReferralUpdate(referralId, { serviceRequest }) {
  store.upsertReferral(referralId, {
    serviceRequest,
    reason: extractReasonText(serviceRequest),
  });

  store.addNotification({
    referralId,
    type: 'referral_updated',
    message: `Referral ${referralId.substring(0, 8)}... data updated`,
  });

  console.log(`[REFERRAL] Updated referral data for ${referralId}`);
}

function handleStatusUpdate(referralId, { task }) {
  const status = task?.status || 'unknown';
  const businessStatus = task?.businessStatus?.coding?.[0]?.display || task?.businessStatus?.coding?.[0]?.code || task?.businessStatus?.text || '';
  const mappedStatus = mapTaskStatus(status, businessStatus);

  store.upsertReferral(referralId, {
    status: mappedStatus,
    taskStatus: status,
    businessStatus,
  });

  store.addNotification({
    referralId,
    type: 'status_change',
    message: `Referral ${referralId.substring(0, 8)}... status changed to: ${mapTaskStatus(status)}`,
  });

  console.log(`[REFERRAL] Status update for ${referralId}: ${status} (${businessStatus})`);

  const existing = store.getReferral(referralId);
  email.notifyStatusChange({ referralId, patientName: existing?.patientName, category: existing?.category, oldStatus: existing?.status, newStatus: mapTaskStatus(status), businessStatus });
}

function handleAppointmentAdd(referralId, { appointment }) {
  store.upsertReferral(referralId, {
    status: 'scheduled',
    appointmentStatus: appointment?.status,
    appointmentStart: appointment?.start,
    appointmentEnd: appointment?.end,
    appointmentDescription: appointment?.description,
  });

  store.addNotification({
    referralId,
    type: 'appointment_added',
    message: `Appointment scheduled for referral ${referralId.substring(0, 8)}...: ${appointment?.start || ''}`,
  });

  console.log(`[REFERRAL] Appointment added for ${referralId}: ${appointment?.start}`);

  const existingRef = store.getReferral(referralId);
  email.notifyAppointment({ referralId, patientName: existingRef?.patientName, appointmentStart: appointment?.start, appointmentEnd: appointment?.end, description: appointment?.description });
}

function handleAppointmentUpdate(referralId, { appointment }) {
  const apptStatus = appointment?.status;
  // 'noshow' is the FHIR Appointment status code for patient did not attend
  const isNoShow = apptStatus === 'noshow';

  const update = {
    appointmentStatus: apptStatus,
    appointmentStart: appointment?.start,
    appointmentEnd: appointment?.end,
  };
  if (isNoShow) update.status = 'no-show';

  store.upsertReferral(referralId, update);

  store.addNotification({
    referralId,
    type: isNoShow ? 'no_show' : 'appointment_updated',
    message: isNoShow
      ? `Patient no-show for referral ${referralId.substring(0, 8)}...`
      : `Appointment updated for referral ${referralId.substring(0, 8)}...`,
  });

  console.log(`[REFERRAL] Appointment ${isNoShow ? 'NO-SHOW' : 'updated'} for ${referralId}`);
}

function handleReferralRevoked(referralId, { communication }) {
  const reason = communication?.payload?.[0]?.contentString || 'No reason provided';
  const reasonLower = reason.toLowerCase();

  // Detect if patient declined or is not responding vs. a regular cancellation
  const isPatientNotResponding =
    reasonLower.includes('not responding') ||
    reasonLower.includes('patient declined') ||
    reasonLower.includes('patient cancel') ||
    reasonLower.includes('no response') ||
    reasonLower.includes('did not respond');

  const mappedStatus = isPatientNotResponding ? 'patient-not-responding' : 'cancelled';

  store.upsertReferral(referralId, {
    status: mappedStatus,
    cancellationReason: reason,
  });

  store.addNotification({
    referralId,
    type: 'referral_cancelled',
    message: `Referral ${referralId.substring(0, 8)}... cancelled: ${reason}`,
  });

  console.log(`[REFERRAL] Referral ${referralId} cancelled: ${reason}`);

  const cancelledRef = store.getReferral(referralId);
  email.notifyReferralCancelled({ referralId, patientName: cancelledRef?.patientName, reason });
}

function handleCommunication(referralId, { communication }) {
  const messageText = communication?.payload?.[0]?.contentString || 'No message content';
  const sender = communication?.sender?.reference || 'Unknown';

  store.addNotification({
    referralId,
    type: 'communication',
    message: `Message on referral ${referralId.substring(0, 8)}...: ${messageText.substring(0, 100)}`,
  });

  console.log(`[REFERRAL] Communication for ${referralId} from ${sender}`);

  const commRef = store.getReferral(referralId);
  email.notifyCommunication({ referralId, patientName: commRef?.patientName, messageText: messageText.substring(0, 500), sender });
}

// ── Helpers ───────────────────────────────────────────

function findResource(entries, resourceType) {
  const entry = entries.find(
    (e) => e.resource && e.resource.resourceType === resourceType
  );
  return entry ? entry.resource : null;
}

function extractReasonText(serviceRequest) {
  if (!serviceRequest?.note?.length) return '';
  // Ocean puts the referral reason in the first note text
  const noteText = serviceRequest.note[0].text || '';
  // Strip HTML tags for plain text
  return noteText.replace(/<[^>]*>/g, '').substring(0, 500);
}

/**
 * Maps FHIR Task status + businessStatus to our referral lifecycle statuses.
 *
 * Lifecycle: ordered → accepted → rejected | scheduled → no-show | patient-not-responding → completed → archived
 */
function mapTaskStatus(taskStatus, businessStatus) {
  const bs = (businessStatus || '').toLowerCase();

  // businessStatus overrides take priority (Ocean sends these for nuanced states)
  if (bs.includes('no show') || bs.includes('noshow') || bs.includes('no-show')) return 'no-show';
  if (bs.includes('not responding') || bs.includes('patient declined') || bs.includes('patient cancel') || bs.includes('no response')) return 'patient-not-responding';
  if (bs.includes('archived') || bs.includes('archive') || bs.includes('lifecycle complete')) return 'archived';
  if (bs.includes('complete') && taskStatus === 'completed') return 'archived'; // completed + archived note = lifecycle done

  const statusMap = {
    'requested':        'ordered',
    'received':         'ordered',
    'accepted':         'accepted',
    'rejected':         'rejected',
    'in-progress':      'scheduled',
    'on-hold':          'no-show',      // Ocean uses on-hold when appointment is held/no-show
    'completed':        'completed',
    'cancelled':        'cancelled',
    'entered-in-error': 'cancelled',
    'failed':           'rejected',
  };
  return statusMap[taskStatus] || taskStatus;
}

/**
 * GET /api/referrals
 * Returns all referrals as JSON.
 */
function listReferrals(_req, res) {
  res.json(store.getAllReferrals());
}

/**
 * GET /api/referrals/:id
 * Returns a single referral.
 */
function getReferral(req, res) {
  const referral = store.getReferral(req.params.id);
  if (!referral) {
    return res.status(404).json({ error: 'Referral not found' });
  }
  res.json({ id: req.params.id, ...referral });
}

/**
 * POST /api/referrals/:id/reset
 * Resets a referral back to 'ordered' state (clears simulated test data).
 */
function resetReferral(req, res) {
  const ok = store.resetReferral(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Referral not found' });
  res.json({ status: 'reset', id: req.params.id });
}

/**
 * POST /api/referrals/:id/ocean-url
 * Saves the user-supplied Ocean referral URL (ref + accessKey).
 */
function setOceanUrl(req, res) {
  const { url } = req.body;
  if (!url || typeof url !== 'string') return res.status(400).json({ error: 'Missing url' });
  // Accept only cognisantmd.com URLs to prevent open redirect abuse
  let parsed;
  try { parsed = new URL(url); } catch { return res.status(400).json({ error: 'Invalid URL' }); }
  if (!parsed.hostname.endsWith('cognisantmd.com')) {
    return res.status(400).json({ error: 'URL must be a cognisantmd.com URL' });
  }
  const ok = store.setOceanReferralUrl(req.params.id, url);
  if (!ok) return res.status(404).json({ error: 'Referral not found' });
  res.json({ status: 'saved' });
}

/**
 * GET /api/notifications
 * Returns recent notifications.
 */
function listNotifications(_req, res) {
  res.json(store.getNotifications());
}

/**
 * POST /api/notifications/:id/read
 * Marks a notification as read.
 */
function markRead(req, res) {
  store.markNotificationRead(req.params.id);
  res.json({ status: 'ok' });
}

/**
 * GET /api/specialists
 * Returns specialist/service data from Ocean HS API (or curated static fallback).
 * Query params:
 *   ?category=Cardiology  - filter by specialty
 *   ?q=keyword            - free text filter
 */
async function listSpecialists(req, res) {
  const category = req.query.category || '';
  const query = req.query.q || '';
  const result = await oceanService.getHealthServices({ category, query });
  const data = Array.isArray(result.data) ? result.data : [];
  res.json({
    source: result.source,
    specialties: oceanService.getSpecialtyList(),
    count: data.length,
    data,
  });
}

  function csvEscape(value) {
    const str = value == null ? '' : String(value);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildSpecialistsCsv(rows) {
    const header = [
      'facility',
      'address',
      'phone',
      'fax',
      'specialty',
      'services',
      'specialist',
      'waitTime',
      'acceptingReferrals',
    ];

    const lines = rows.map((s) => [
      csvEscape(s.facility),
      csvEscape(s.address),
      csvEscape(s.phone),
      csvEscape(s.fax),
      csvEscape(s.specialty),
      csvEscape(Array.isArray(s.services) ? s.services.join('; ') : s.services || ''),
      csvEscape(s.specialist),
      csvEscape(s.waitTime),
      csvEscape(Boolean(s.acceptingReferrals)),
    ].join(','));

    return `${header.join(',')}\n${lines.join('\n')}`;
  }

  /**
   * GET /api/specialists.csv
   * Download specialists/service data as CSV for sharing with developers.
   */
  async function listSpecialistsCsv(req, res) {
    const category = req.query.category || '';
    const query = req.query.q || '';
    const mode = req.query.mode || 'default';

    let result;
    if (mode === 'live') {
      try {
        result = await oceanService.getHealthServicesLive({ category, query });
      } catch (e) {
        return res.status(502).json({
          error: 'ocean_live_unavailable',
          message: e.message,
          details: e.details || null,
        });
      }
    } else {
      result = await oceanService.getHealthServices({ category, query });
    }

    const data = Array.isArray(result.data) ? result.data : [];
    const csv = buildSpecialistsCsv(data);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="specialists-${result.source}-${stamp}.csv"`);
    res.send(csv);
  }

/**
 * GET /api/specialists/live
 * Strict real-time specialist/service data from Ocean only (no static fallback).
 */
async function listSpecialistsLive(req, res) {
  const category = req.query.category || '';
  const query = req.query.q || '';
  try {
    const result = await oceanService.getHealthServicesLive({ category, query });
    const data = Array.isArray(result.data) ? result.data : [];
    return res.json({
      source: result.source,
      mode: 'live-only',
      specialties: oceanService.getSpecialtyList(),
      count: data.length,
      data,
    });
  } catch (e) {
    return res.status(502).json({
      error: 'ocean_live_unavailable',
      message: e.message,
      details: e.details || null,
    });
  }
}

/**
 * GET /api/referral-superset/:patientId
 * Returns the complete superset FHIR ServiceRequest for a patient.
 * Shows every field with DB placeholder mappings.
 * Optional query params to override any section:
 *   ?specialty=Cardiology&reasonForReferral=...&requestedTests=...&priority=urgent
 */
function getReferralSuperset(req, res) {
  const { patientId } = req.params;
  const options = {
    specialty:              req.query.specialty              || undefined,
    specialtyCode:          req.query.specialtyCode          || undefined,
    reasonForReferral:      req.query.reasonForReferral      || undefined,
    history:                req.query.history                || undefined,
    requestedTests:         req.query.requestedTests         || undefined,
    requestedConsultations: req.query.requestedConsultations || undefined,
    priority:               req.query.priority               || undefined,
    encounterId:            req.query.encounterId            || undefined,
    encounterDate:          req.query.encounterDate          || undefined,
    encounterType:          req.query.encounterType          || undefined,
    referringName:          req.query.referringName          || undefined,
    referringCpso:          req.query.referringCpso          || undefined,
    referringPhone:         req.query.referringPhone         || undefined,
    referringFax:           req.query.referringFax           || undefined,
    referringClinic:        req.query.referringClinic        || undefined,
    phiConsent:             req.query.phiConsent === 'true'  ? true : req.query.phiConsent === 'false' ? false : undefined,
  };

  // Remove undefined keys so builder uses its own defaults
  Object.keys(options).forEach((k) => { if (options[k] === undefined) delete options[k]; });

  const sr = fhirService.buildSupersetServiceRequest(patientId, options);
  if (!sr) {
    return res.status(404).json({ error: 'Patient not found', patientId });
  }

  res.json(sr);
}

module.exports = {
  processMessages,
  listReferrals,
  getReferral,
  resetReferral,
  setOceanUrl,
  listNotifications,
  markRead,
  listSpecialists,
  listSpecialistsCsv,
  listSpecialistsLive,
  getReferralSuperset,
};
