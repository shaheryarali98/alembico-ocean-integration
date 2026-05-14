/**
 * routes/oidcRoutes.js
 * ────────────────────
 * OpenID-Connect discovery + JWKS routes.
 */

const { Router } = require('express');
const oidcController = require('../controllers/oidcController');

const router = Router();

router.get('/.well-known/openid-configuration', oidcController.discovery);

// SMART App Launch discovery – Ocean reads this to get the issuer and
// authorization/token endpoint URLs.  Without it Ocean says:
//   "SMART launch failed – the SMART launch issuer is missing"
router.get('/.well-known/smart-configuration', oidcController.smartConfig);

router.get('/jwks', oidcController.jwks);

module.exports = router;
