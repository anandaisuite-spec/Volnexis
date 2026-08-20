'use strict';

const { verifyTurnstileToken } = require('./LandingPage.service');

/**
 * POST /api/auth/verify-turnstile
 * Body: { token } — the Cloudflare Turnstile widget token.
 * The client calls this BEFORE creating the Firebase account, so bots
 * are stopped at the CAPTCHA even though signup itself happens client-side.
 */
const verifyTurnstile = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ success: false, message: 'token is required' });
    }

    const result = await verifyTurnstileToken(token, req.ip);
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: 'CAPTCHA verification failed — please try again.',
        errors:  result.errors,
      });
    }

    return res.json({ success: true });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Internal server error',
    });
  }
};

/**
 * GET /api/auth/me  (behind verifyFirebaseToken)
 * Returns the server-verified identity from the Firebase ID token —
 * proves end-to-end that backend token verification works.
 */
const me = async (req, res) => {
  return res.json({ success: true, data: req.firebaseUser });
};

module.exports = { verifyTurnstile, me };
