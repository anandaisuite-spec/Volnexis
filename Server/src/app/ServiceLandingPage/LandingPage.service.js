'use strict';

/**
 * LandingPage.service.js
 * ─────────────────────────────────────────────────────────────────
 * Auth support services for the Firebase-backed login flow.
 *
 * Credential handling (register/login/password hashing) now lives in
 * Firebase Authentication — the browser talks to Firebase directly.
 * What remains server-side:
 *   • Cloudflare Turnstile verification (CAPTCHA gate on signup)
 * ─────────────────────────────────────────────────────────────────
 */

const axios = require('axios');

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// The .env uses TURNSITE_* (as written); accept the standard spelling too.
function _turnstileSecret() {
  return process.env.TURNSTILE_SECRET_KEY || process.env.TURNSITE_SECRET_KEY || null;
}

function isTurnstileConfigured() {
  return !!_turnstileSecret();
}

/**
 * Verifies a Turnstile widget token with Cloudflare.
 * @param {string} token     the token from the client-side widget
 * @param {string} remoteIp  optional caller IP for stricter validation
 * @returns {Promise<{ success: boolean, errors?: string[] }>}
 */
async function verifyTurnstileToken(token, remoteIp) {
  const secret = _turnstileSecret();
  if (!secret) {
    const err = new Error('Turnstile is not configured on the server');
    err.statusCode = 503;
    throw err;
  }

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.append('remoteip', remoteIp);

  const { data } = await axios.post(TURNSTILE_VERIFY_URL, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 10_000,
  });

  return { success: !!data.success, errors: data['error-codes'] ?? [] };
}

module.exports = { verifyTurnstileToken, isTurnstileConfigured };
