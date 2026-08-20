'use strict';

const express = require('express');
const router  = express.Router();
const { verifyTurnstile, me } = require('./LandingPage.controller');
const { verifyFirebaseToken } = require('../../middleware/verifyFirebaseToken');

// Auth is handled by Firebase on the client (email/password + Google).
// The old bcrypt /register and /login endpoints are gone — the server's
// role is CAPTCHA verification and ID-token verification.

// POST /api/auth/verify-turnstile — CAPTCHA gate before Firebase signup
router.post('/verify-turnstile', verifyTurnstile);

// GET /api/auth/me — verified identity from the Firebase ID token
router.get('/me', verifyFirebaseToken, me);

module.exports = router;
