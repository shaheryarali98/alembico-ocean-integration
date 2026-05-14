/**
 * routes/referralRoutes.js
 * ────────────────────────
 * Routes for receiving Ocean FHIR messages and managing referrals.
 */

const { Router } = require('express');
const referralController = require('../controllers/referralController');

const router = Router();

// Ocean sends FHIR message bundles to this endpoint
router.post('/fhir/\\$process-messages', referralController.processMessages);
// Ocean does a GET health-check on this endpoint before sending POSTs
router.get('/fhir/\\$process-messages', (_req, res) => res.status(200).json({ status: 'ok' }));

// API endpoints for referral tracking
router.get('/api/referrals', referralController.listReferrals);
router.get('/api/referrals/:id', referralController.getReferral);
router.post('/api/referrals/:id/reset', referralController.resetReferral);
router.post('/api/referrals/:id/ocean-url', referralController.setOceanUrl);

// Notifications
router.get('/api/notifications', referralController.listNotifications);
router.post('/api/notifications/:id/read', referralController.markRead);

// Specialists / Health Services (Ocean HS API proxy)
router.get('/api/specialists', referralController.listSpecialists);
router.get('/api/specialists.csv', referralController.listSpecialistsCsv);
router.get('/api/specialists/live', referralController.listSpecialistsLive);

// Referral superset payload — full field map with DB placeholders
router.get('/api/referral-superset/:patientId', referralController.getReferralSuperset);

module.exports = router;
