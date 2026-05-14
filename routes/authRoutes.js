/**
 * routes/authRoutes.js
 * ────────────────────
 * OAuth 2.0 / SMART on FHIR authorization routes.
 */

const { Router } = require('express');
const authController = require('../controllers/authController');

const router = Router();

router.get('/authorize', authController.authorize);
router.post('/token', authController.token);

module.exports = router;
