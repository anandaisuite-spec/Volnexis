'use strict';

/**
 * upstoxAutoLogin.js
 * ─────────────────────────────────────────────────────────────────
 * Headless Playwright automation for the Upstox daily token refresh.
 *
 * Upstox has no headless token API — login is browser-based OAuth. This
 * script drives a headless Chromium through the login flow:
 *   1. Open the OAuth authorization dialog (carries client_id + redirect_uri)
 *   2. Enter UPSTOX_MOBILE → continue
 *   3. Enter UPSTOX_PIN
 *   4. Generate a TOTP from UPSTOX_TOTP_SECRET and enter it
 *   5. Intercept the redirect to .../api/upstox/callback?code=XXXX
 *   6. Extract `code` and hand it to upstoxTokenManager.exchangeCodeForToken()
 *
 * IMPORTANT — fragility notice:
 *   Upstox can (and does) change their login page markup, the order of
 *   PIN vs TOTP steps, and may occasionally require SMS OTP instead of
 *   TOTP. This script uses defensive multi-selector fallbacks and saves a
 *   screenshot to data/upstox_login_fail.png on any failure so the broken
 *   step is diagnosable. If Upstox changes the DOM, update SELECTORS below.
 *
 * Env required: UPSTOX_MOBILE, UPSTOX_PIN, UPSTOX_TOTP_SECRET,
 *               UPSTOX_API_KEY, UPSTOX_REDIRECT_URI (+ SECRET for exchange).
 * ─────────────────────────────────────────────────────────────────
 */

const path                 = require('path');
const { authenticator }    = require('otplib');
const tokenMgr             = require('./upstoxTokenManager');

const FAIL_SHOT = path.join(__dirname, '../data/upstox_login_fail.png');
const NAV_TIMEOUT = 30_000;

// ─── Selector candidates (first visible match wins) ───────────────
// Upstox's markup varies; we try several per field.
const SELECTORS = {
  mobile: [
    'input#mobileNum', 'input[name="mobileNum"]', 'input[type="tel"]',
    'input[name="mobile"]', 'input[placeholder*="obile" i]',
  ],
  mobileSubmit: [
    'button#getOtp', 'button:has-text("Get OTP")', 'button:has-text("Continue")',
    'button:has-text("Next")', 'button[type="submit"]',
  ],
  pin: [
    'input#pinCode', 'input[name="pinCode"]', 'input[name="pin"]',
    'input[type="password"]', 'input[placeholder*="PIN" i]',
  ],
  pinSubmit: [
    'button#pinContinueBtn', 'button:has-text("Continue")',
    'button:has-text("Confirm")', 'button[type="submit"]',
  ],
  totp: [
    'input#otpNum', 'input[name="otp"]', 'input[name="totp"]',
    'input[placeholder*="TOTP" i]', 'input[placeholder*="authenticator" i]',
    'input[autocomplete="one-time-code"]',
  ],
  totpSubmit: [
    'button#continueBtn', 'button:has-text("Continue")',
    'button:has-text("Verify")', 'button:has-text("Login")', 'button[type="submit"]',
  ],
};

function _validateEnv() {
  const REQUIRED = ['UPSTOX_MOBILE', 'UPSTOX_PIN', 'UPSTOX_TOTP_SECRET', 'UPSTOX_API_KEY', 'UPSTOX_REDIRECT_URI'];
  const missing = REQUIRED.filter((k) => {
    const v = process.env[k];
    return !v || v.trim() === '' || v.includes('your_');
  });
  if (missing.length) {
    throw new Error(`Missing/placeholder env vars: ${missing.join(', ')}`);
  }
}

// Try a list of selectors; fill the first one that becomes visible.
async function _fillFirst(page, selectors, value, label) {
  for (const sel of selectors) {
    const el = page.locator(sel).first();
    try {
      await el.waitFor({ state: 'visible', timeout: 6_000 });
      await el.fill('');
      await el.fill(value);
      console.log(`[UpstoxAutoLogin] Filled ${label} via ${sel}`);
      return true;
    } catch { /* try next */ }
  }
  throw new Error(`Could not find ${label} field (tried: ${selectors.join(', ')})`);
}

// Click the first selector that becomes visible.
async function _clickFirst(page, selectors, label) {
  for (const sel of selectors) {
    const el = page.locator(sel).first();
    try {
      await el.waitFor({ state: 'visible', timeout: 6_000 });
      await el.click();
      console.log(`[UpstoxAutoLogin] Clicked ${label} via ${sel}`);
      return true;
    } catch { /* try next */ }
  }
  throw new Error(`Could not find ${label} button (tried: ${selectors.join(', ')})`);
}

// Like _clickFirst, but waits for the button to become ENABLED first.
// Upstox's PIN "Continue" button stays disabled until the field is filled.
async function _waitEnabledClick(page, selectors, label) {
  for (const sel of selectors) {
    const el = page.locator(sel).first();
    try {
      await el.waitFor({ state: 'visible', timeout: 6_000 });
      // poll until enabled (max ~5s)
      for (let i = 0; i < 25; i++) {
        if (await el.isEnabled()) break;
        await page.waitForTimeout(200);
      }
      await el.click();
      console.log(`[UpstoxAutoLogin] Clicked ${label} (enabled) via ${sel}`);
      return true;
    } catch { /* try next */ }
  }
  throw new Error(`Could not find/enable ${label} button (tried: ${selectors.join(', ')})`);
}

/**
 * Runs the full headless login and returns the OAuth `code`, or throws.
 */
async function _captureAuthCode() {
  // Lazy-require so the server can boot even if playwright isn't installed.
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch { throw new Error('playwright not installed — run: npm install playwright && npx playwright install chromium'); }

  const redirectUri = process.env.UPSTOX_REDIRECT_URI;
  const dialogUrl   = tokenMgr.getLoginUrl();   // carries client_id + redirect_uri

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page    = await context.newPage();
  page.setDefaultTimeout(NAV_TIMEOUT);

  let capturedCode = null;

  // Watch every outgoing request. The moment the browser navigates to the
  // callback URL (redirect from Upstox after login), extract the code.
  // Using 'request' fires before the page tries to load the URL, so it works
  // whether the server is running or not. We also route-abort it to avoid
  // a "connection refused" error spilling to the browser.
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith(redirectUri)) {
      try {
        capturedCode = new URL(url).searchParams.get('code') ?? null;
      } catch { /* ignore */ }
    }
  });
  await page.route(`${redirectUri}**`, (route) => route.abort());

  try {
    console.log('[UpstoxAutoLogin] Opening authorization dialog…');
    await page.goto(dialogUrl, { waitUntil: 'domcontentloaded' });

    // Confirmed Upstox order: mobile → TOTP → PIN → (redirect with code).
    // We still tolerate the PIN appearing before TOTP, by checking which
    // field is visible at each step.

    // ── Step 1: mobile number ──────────────────────────────────────
    await _fillFirst(page, SELECTORS.mobile, process.env.UPSTOX_MOBILE, 'mobile');
    await _clickFirst(page, SELECTORS.mobileSubmit, 'mobile-submit');
    await page.waitForTimeout(2_500);

    // ── Step 2: TOTP (authenticator code) ──────────────────────────
    if (await _isAnyVisible(page, SELECTORS.totp)) {
      const totp = authenticator.generate(process.env.UPSTOX_TOTP_SECRET);
      console.log('[UpstoxAutoLogin] Generated TOTP for current 30s window.');
      await _fillFirst(page, SELECTORS.totp, totp, 'TOTP');
      await _clickFirst(page, SELECTORS.totpSubmit, 'TOTP-submit');
      await page.waitForTimeout(3_000);
    }
    if (capturedCode) return capturedCode;

    // ── Step 3: 6-digit PIN ────────────────────────────────────────
    // The PIN page's Continue button is disabled until the field is filled,
    // so fill first, then click. Submitting this triggers the OAuth redirect.
    if (await _isAnyVisible(page, SELECTORS.pin)) {
      await _fillFirst(page, SELECTORS.pin, process.env.UPSTOX_PIN, 'PIN');
      await _waitEnabledClick(page, SELECTORS.pinSubmit, 'PIN-submit');
    }

    // ── Step 4: wait for the redirect (code capture) ───────────────
    await _waitForCode(() => capturedCode, 25_000);
    if (!capturedCode) throw new Error('Login completed but no OAuth code captured (check credentials / OTP type)');

    console.log('[UpstoxAutoLogin] OAuth code captured.');
    return capturedCode;
  } catch (err) {
    try { await page.screenshot({ path: FAIL_SHOT, fullPage: true }); console.error(`[UpstoxAutoLogin] Saved failure screenshot → ${FAIL_SHOT}`); }
    catch { /* screenshot best-effort */ }
    throw err;
  } finally {
    await browser.close();
  }
}

async function _isAnyVisible(page, selectors) {
  for (const sel of selectors) {
    try {
      if (await page.locator(sel).first().isVisible()) return true;
    } catch { /* ignore */ }
  }
  return false;
}

function _waitForCode(getCode, timeoutMs) {
  return new Promise((resolve) => {
    const start = Date.now();
    const iv = setInterval(() => {
      if (getCode() || Date.now() - start > timeoutMs) { clearInterval(iv); resolve(); }
    }, 300);
  });
}

// ─── Public API ───────────────────────────────────────────────────

/**
 * Runs the headless login, exchanges the code, and persists the token.
 * @returns {Promise<{ success: boolean, expiresAt?: string, error?: string }>}
 */
// True when the token store was refreshed within the last ~30s — i.e. the
// callback route already exchanged this login's single-use code.
function _tokenFreshlyExchanged() {
  return tokenMgr.hasValidToken() && Date.now() - tokenMgr.getLastRefreshTime() < 30_000;
}

async function refreshUpstoxToken() {
  try {
    _validateEnv();
    console.log('[UpstoxAutoLogin] Starting headless token refresh…');
    const code = await _captureAuthCode();

    // The browser's redirect may hit /api/upstox/callback, which exchanges
    // the code server-side. OAuth codes are single-use — exchanging again
    // would 401. Give that in-flight exchange up to 5s to land first.
    for (let i = 0; i < 10; i++) {
      if (_tokenFreshlyExchanged()) {
        console.log('[UpstoxAutoLogin] Token already exchanged by callback route — done.');
        return { success: true, expiresAt: new Date(tokenMgr.getExpiresAt()).toISOString() };
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    await tokenMgr.exchangeCodeForToken(code);
    const expiresAt = new Date(tokenMgr.getExpiresAt()).toISOString();
    console.log(`[UpstoxAutoLogin] ✅ Token refreshed — valid until ${expiresAt}`);
    return { success: true, expiresAt };
  } catch (err) {
    // If a valid token exists despite the error (e.g. the callback route won
    // the exchange race mid-flight), the refresh actually succeeded.
    if (tokenMgr.hasValidToken()) {
      console.log('[UpstoxAutoLogin] Token already exchanged by callback route — done.');
      return { success: true, expiresAt: new Date(tokenMgr.getExpiresAt()).toISOString() };
    }
    console.error('[UpstoxAutoLogin] ❌ Refresh failed:', err.message);
    return { success: false, error: err.message };
  }
}

// ─── Daily scheduler (03:25 IST) ─────────────────────────────────

let _timer = null;
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

function _msUntilNext0325Ist() {
  const now    = Date.now();
  const istNow = new Date(now + IST_OFFSET_MS);
  const target = new Date(Date.UTC(
    istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 3, 25, 0,
  ));
  let fireUtc = target.getTime() - IST_OFFSET_MS;     // 03:25 IST in UTC epoch
  if (fireUtc <= now) fireUtc += 24 * 3600 * 1000;    // already past → tomorrow
  return fireUtc - now;
}

function _scheduleNext() {
  const delay = _msUntilNext0325Ist();
  const mins  = Math.round(delay / 60_000);
  console.log(`[UpstoxAutoLogin] Next auto-refresh scheduled in ${mins} min (03:25 IST).`);
  _timer = setTimeout(async () => {
    await refreshUpstoxToken();
    _scheduleNext();   // re-arm for the following day
  }, delay);
  if (typeof _timer.unref === 'function') _timer.unref();
}

/**
 * Starts the daily scheduler and, if no valid token exists, runs one
 * refresh immediately on boot.
 */
function start({ refreshIfMissing = true } = {}) {
  if (_timer) return;
  _scheduleNext();
  if (refreshIfMissing && !tokenMgr.hasValidToken()) {
    console.log('[UpstoxAutoLogin] No valid token on boot — running initial refresh…');
    refreshUpstoxToken().catch((e) => console.error('[UpstoxAutoLogin] Boot refresh error:', e.message));
  }
}

function stop() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
}

module.exports = { refreshUpstoxToken, start, stop };
