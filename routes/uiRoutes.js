/**
 * routes/uiRoutes.js
 * ──────────────────
 * Dashboard and UI routes.
 */

const { Router } = require('express');
const uiController = require('../controllers/uiController');

const router = Router();

// Public routes
router.get('/login', uiController.loginPage);
router.post('/login', uiController.loginSubmit);
router.get('/logout', uiController.logout);

// Protected routes
router.get('/dashboard', uiController.requireAuth, uiController.dashboard);
router.get('/encounter', uiController.requireAuth, uiController.encounterPage);
router.get('/launch/ocean', uiController.requireAuth, uiController.launchOcean);
router.get('/encounter/referral', uiController.requireAuth, uiController.encounterReferralLaunch);
router.get('/launch/physician-view', uiController.requireAuth, uiController.launchPhysicianView);

// Patient selection (session-based)
router.post('/api/select-patient', uiController.requireAuth, uiController.selectPatient);
router.get('/api/patients', uiController.requireAuth, uiController.listPatientsApi);

// External physician app integration
router.get('/api/integrations/launch-context', uiController.launchContext);
router.post('/api/integrations/referrals/complete', uiController.completeReferralFromExternal);

// Referral detail page
router.get('/referral/:id', uiController.requireAuth, uiController.referralDetail);

// Specialists directory page
router.get('/specialists', uiController.requireAuth, uiController.specialistsPage);

// FHIR auto-fill test & flow inspector
router.get('/fhir-test', uiController.requireAuth, uiController.fhirTestPage);

module.exports = router;
