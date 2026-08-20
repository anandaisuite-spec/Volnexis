'use strict';

/**
 * routes/upstox.js
 * ─────────────────────────────────────────────────────────────────
 * Semi-automatic Upstox OAuth login.
 *
 *   GET /api/upstox/login     → 302 redirect to the Upstox login dialog.
 *                               (Open this once per day in a browser.)
 *   GET /api/upstox/callback  → Upstox redirects here with ?code=…;
 *                               we exchange it for a token, persist it,
 *                               and (re)connect the live feed.
 *   GET /api/upstox/status    → JSON: token validity + expiry + login URL.
 *
 * The redirect_uri configured in your Upstox app MUST exactly match
 * UPSTOX_REDIRECT_URI in .env (default http://localhost:3001/api/upstox/callback).
 * ─────────────────────────────────────────────────────────────────
 */

const express    = require('express');
const router     = express.Router();
const tokenMgr   = require('../services/upstoxTokenManager');
const upstoxFeed = require('../services/upstoxFeed');

// GET /api/upstox/login — kick off the OAuth dialog
router.get('/login', (req, res) => {
  try {
    return res.redirect(tokenMgr.getLoginUrl());
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/upstox/callback — Upstox redirects here with ?code=…
router.get('/callback', async (req, res) => {
  const { code, error, error_description: errorDesc } = req.query;

  if (error) {
    return res
      .status(400)
      .send(`<h2>Upstox login failed</h2><p>${error}: ${errorDesc ?? ''}</p>` +
            `<p><a href="/api/upstox/login">Try again</a></p>`);
  }
  if (!code) {
    return res.status(400).send('<h2>Missing authorization code</h2>');
  }

  try {
    await tokenMgr.exchangeCodeForToken(String(code));

    // Reconnect the live feed with the fresh token.
    try {
      upstoxFeed.instance.stop();
      upstoxFeed.instance.start();
    } catch { /* feed will pick up token on next attempt */ }

    const expIso = new Date(tokenMgr.getExpiresAt()).toISOString();
    return res.send(
      `<!doctype html><html><body style="font-family:system-ui;padding:40px">` +
      `<h2>✅ Upstox connected</h2>` +
      `<p>Access token saved. Valid until <b>${expIso}</b>.</p>` +
      `<p>The live feed is reconnecting now — you can close this tab.</p>` +
      `</body></html>`,
    );
  } catch (err) {
    console.error('[UpstoxOAuth] Token exchange failed:', err.message);
    return res
      .status(500)
      .send(`<h2>Token exchange failed</h2><p>${err.message}</p>` +
            `<p><a href="/api/upstox/login">Try again</a></p>`);
  }
});

// GET /api/upstox/status — quick health/expiry check
router.get('/status', (req, res) => {
  res.json({
    success:    true,
    valid:      tokenMgr.hasValidToken(),
    expiresAt:  tokenMgr.getExpiresAt() ? new Date(tokenMgr.getExpiresAt()).toISOString() : null,
    connected:  upstoxFeed.instance.connected,
    loginUrl:   '/api/upstox/login',
  });
});

module.exports = router;
