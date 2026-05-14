/**
 * routes/fhirRoutes.js
 * ────────────────────
 * FHIR R4 endpoints (metadata, Patient read, $everything).
 */

const { Router } = require('express');
const fhirController = require('../controllers/fhirController');
const oidcController = require('../controllers/oidcController');

const router = Router();

// SMART/OIDC discovery served under the FHIR base path.
// Ocean fetches these when it receives iss=<baseUrl>/fhir
router.get('/fhir/.well-known/smart-configuration', oidcController.smartConfig);
router.get('/fhir/.well-known/openid-configuration', oidcController.discovery);

router.get('/fhir/metadata', fhirController.metadata);
router.get('/fhir/Patient/:id/\\$everything', fhirController.getPatientEverything);
router.get('/fhir/Patient/:id', fhirController.getPatient);router.get('/fhir/ServiceRequest/:id', fhirController.getServiceRequest);
module.exports = router;
