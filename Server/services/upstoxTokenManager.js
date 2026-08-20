'use strict';

/**
 * upstoxTokenManager.js
 * ─────────────────────────────────────────────────────────────────
 * Manages the Upstox access token lifecycle.
 *
 * Upstox uses browser-based OAuth 2.0 (authorization-code flow) — there
 * is no headless TOTP login API. So this manager:
 *   1. Persists the token to data/upstox_token.json (survives restarts)
 *   2. Seeds from UPSTOX_ACCESS_TOKEN in .env on first boot
 *   3. Exchanges an OAuth `code` for a fresh token (called by the
 *      /api/upstox/callback route after the daily one-click login)
 *   4. Runs a scheduler that warns when the token is near expiry
 *
 * Upstox tokens are valid until ~03:30 IST the next day (not a rolling
 * 24h window). We compute expiry from the JWT `exp` claim when possible,
 * else assume next 03:30 IST.
 * ─────────────────────────────────────────────────────────────────
 */

const fs    = require('fs');
const path  = require('path');
const axios = require('axios');

const TOKEN_FILE = path.join(__dirname, '../data/upstox_token.json');
const TOKEN_URL  = 'https://api.upstox.com/v2/login/authorization/token';

// ─── In-memory state ──────────────────────────────────────────────

let _token           = null;
let _expiresAt       = 0;
let _lastRefreshedAt = 0;

// ─── Expiry helpers ──────────────────────────────────────────────

// Decode a JWT's `exp` (seconds) without verifying the signature.
function _expFromJwt(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
    return payload?.exp ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

// Fallback: next 03:30 IST (Upstox tokens expire at start-of-day).
function _nextExpiryFallback() {
  const IST = 5.5 * 3600 * 1000;
  const nowIst = new Date(Date.now() + IST);
  const target = new Date(Date.UTC(
    nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate(), 3, 30, 0,
  ));
  let exp = target.getTime() - IST;          // back to UTC epoch
  if (exp <= Date.now()) exp += 24 * 3600 * 1000;
  return exp;
}

function _resolveExpiry(token) {
  return _expFromJwt(token) || _nextExpiryFallback();
}

// ─── Persistence ─────────────────────────────────────────────────

function _load() {
  // 1. Token file (authoritative — written by the OAuth callback)
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      const { token, expiresAt, lastRefreshedAt } = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
      if (token && expiresAt && Date.now() < expiresAt) {
        _token           = token;
        _expiresAt       = expiresAt;
        _lastRefreshedAt = lastRefreshedAt ?? 0;
        process.env.UPSTOX_ACCESS_TOKEN = token;  // keep env in sync for any raw readers
        console.log(`[UpstoxToken] Loaded from file — expires ${new Date(expiresAt).toISOString()}`);
        return;
      }
    }
  } catch { /* fall through */ }

  // 2. Seed from .env (UPSTOX_ACCESS_TOKEN)
  const envToken = process.env.UPSTOX_ACCESS_TOKEN;
  if (envToken) {
    const expiresAt = _resolveExpiry(envToken);
    if (Date.now() < expiresAt) {
      _token           = envToken;
      _expiresAt       = expiresAt;
      _lastRefreshedAt = 0;
      _save();
      console.log(`[UpstoxToken] Seeded from .env — expires ${new Date(expiresAt).toISOString()}`);
    } else {
      console.warn('[UpstoxToken] UPSTOX_ACCESS_TOKEN in .env is already expired — log in via /api/upstox/login');
    }
  } else {
    console.warn('[UpstoxToken] No token available — log in via /api/upstox/login');
  }
}

function _save() {
  try {
    const dir = path.dirname(TOKEN_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      TOKEN_FILE,
      JSON.stringify({ token: _token, expiresAt: _expiresAt, lastRefreshedAt: _lastRefreshedAt }, null, 2),
    );
  } catch (err) {
    console.error('[UpstoxToken] Failed to persist token:', err.message);
  }
}

// ─── Token state ──────────────────────────────────────────────────

function hasValidToken() {
  return !!_token && Date.now() < _expiresAt - 60_000; // 1-min buffer
}

function getToken()     { return hasValidToken() ? _token : null; }
function getExpiresAt() { return _expiresAt; }
function getLastRefreshTime() { return _lastRefreshedAt; }

function setToken(token) {
  _token           = token;
  _expiresAt       = _resolveExpiry(token);
  _lastRefreshedAt = Date.now();
  process.env.UPSTOX_ACCESS_TOKEN = token;
  _save();
  console.log(`[UpstoxToken] Token updated — expires ${new Date(_expiresAt).toISOString()}`);
  return _token;
}

/**
 * Marks the current token dead. Upstox invalidates tokens daily at 03:30 IST
 * regardless of the JWT `exp` claim, so a 401/410 from the API means the
 * token is gone even if it "looks" valid. Forces a re-login.
 */
function invalidate(reason = 'rejected by Upstox') {
  if (!_token) return;
  _token     = null;
  _expiresAt = 0;
  delete process.env.UPSTOX_ACCESS_TOKEN;
  _save();
  console.warn(`[UpstoxToken] Token invalidated (${reason}) — log in via /api/upstox/login`);
}

// ─── OAuth code → token exchange ─────────────────────────────────

/**
 * Exchanges a one-time OAuth `code` (from the Upstox redirect) for an
 * access token, then persists it. Called by /api/upstox/callback.
 * @returns {Promise<string>} the new access token
 */
async function exchangeCodeForToken(code) {
  const apiKey      = process.env.UPSTOX_API_KEY;
  const apiSecret   = process.env.UPSTOX_API_SECRET;
  const redirectUri = process.env.UPSTOX_REDIRECT_URI;

  if (!apiKey || !apiSecret || !redirectUri) {
    throw new Error('UPSTOX_API_KEY, UPSTOX_API_SECRET, UPSTOX_REDIRECT_URI must all be set');
  }
  if (!code) throw new Error('Missing OAuth code');

  const body = new URLSearchParams({
    code,
    client_id:     apiKey,
    client_secret: apiSecret,
    redirect_uri:  redirectUri,
    grant_type:    'authorization_code',
  });

  const { data } = await axios.post(TOKEN_URL, body.toString(), {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept':       'application/json',
    },
    timeout: 15_000,
  });

  if (!data?.access_token) {
    throw new Error(`No access_token in Upstox response: ${JSON.stringify(data)}`);
  }
  return setToken(data.access_token);
}

// Builds the Upstox login-dialog URL the user clicks once per day.
function getLoginUrl() {
  const apiKey      = process.env.UPSTOX_API_KEY;
  const redirectUri = process.env.UPSTOX_REDIRECT_URI;
  const params = new URLSearchParams({
    response_type: 'code',
    client_id:     apiKey,
    redirect_uri:  redirectUri,
  });
  return `https://api.upstox.com/v2/login/authorization/dialog?${params.toString()}`;
}

// ─── Scheduler ───────────────────────────────────────────────────
// Upstox can't refresh headlessly, so we can only WARN as expiry nears.

let _timer = null;

function startScheduler() {
  if (_timer) return;
  _timer = setInterval(() => {
    if (!_token) return;
    const remaining = _expiresAt - Date.now();
    if (remaining <= 0) {
      console.warn('[UpstoxToken] ⚠️  Token EXPIRED — log in again via /api/upstox/login');
    } else if (remaining < 30 * 60 * 1_000) {
      const min = Math.round(remaining / 60_000);
      console.warn(`[UpstoxToken] ⚠️  Token expires in ~${min} min — re-login soon via /api/upstox/login`);
    }
  }, 5 * 60 * 1_000);
  if (typeof _timer.unref === 'function') _timer.unref();
  console.log('[UpstoxToken] Scheduler active (expiry watch every 5 min)');
}

function stopScheduler() {
  if (_timer) { clearInterval(_timer); _timer = null; }
}

// ─── Boot ─────────────────────────────────────────────────────────

_load();

module.exports = {
  getToken, getExpiresAt, getLastRefreshTime,
  hasValidToken, setToken, invalidate, exchangeCodeForToken, getLoginUrl,
  startScheduler, stopScheduler,
};
