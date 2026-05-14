/**
 * controllers/fhirController.js
 * ─────────────────────────────
 * Handles FHIR-related endpoints (metadata, Patient read, $everything).
 */

const fhirService = require('../services/fhirService');

/** Logs FHIR resource requests so we can confirm Ocean is calling our endpoints */
function logFhirRequest(req, resource) {
  const auth = req.headers.authorization || '(none)';
  const tokenSnippet = auth.startsWith('Bearer ') ? auth.slice(7, 20) + '...' : auth;
  console.log(`[FHIR] ${req.method} ${resource} | origin=${req.headers.origin || 'server'} | token=${tokenSnippet}`);
}

/** Helper: send a FHIR resource with the correct Content-Type */
function fhirJson(res, statusOrBody, body) {
  if (body === undefined) { body = statusOrBody; statusOrBody = 200; }
  return res
    .status(statusOrBody)
    .setHeader('Content-Type', 'application/fhir+json; charset=utf-8')
    .json(body);
}

/** GET /fhir/metadata – FHIR CapabilityStatement */
function metadata(req, res) {
  logFhirRequest(req, 'metadata');
  fhirJson(res, fhirService.getCapabilityStatement());
}

/** GET /fhir/Patient/:id – Read a single Patient resource */
function getPatient(req, res) {
  const { id } = req.params;
  if (!id) return fhirJson(res, 400, { error: 'Patient id is required' });
  logFhirRequest(req, `Patient/${id}`);
  const patient = fhirService.getPatientById(id);
  console.log(`[FHIR] Serving Patient: ${patient.name?.[0]?.text || id}`);
  fhirJson(res, patient);
}

/** GET /fhir/ServiceRequest/:id – Read a draft ServiceRequest for form pre-fill */
function getServiceRequest(req, res) {
  const { id } = req.params;
  if (!id) return fhirJson(res, 400, { error: 'ServiceRequest id is required' });
  logFhirRequest(req, `ServiceRequest/${id}`);
  const sr = fhirService.getServiceRequestById(id);
  if (!sr) return fhirJson(res, 404, { resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found', diagnostics: `ServiceRequest/${id} not found` }] });
  console.log(`[FHIR] Serving draft ServiceRequest: ${id}`);
  fhirJson(res, sr);
}

/** GET /fhir/Patient/:id/$everything – Patient-level FHIR operation */
function getPatientEverything(req, res) {
  const { id } = req.params;
  if (!id) return fhirJson(res, 400, { error: 'Patient id is required' });
  logFhirRequest(req, `Patient/${id}/$everything`);
  const bundle = fhirService.getPatientEverything(id);
  console.log(`[FHIR] Serving $everything for ${id}: ${bundle.total} resources`);
  fhirJson(res, bundle);
}

module.exports = { metadata, getPatient, getPatientEverything, getServiceRequest };
