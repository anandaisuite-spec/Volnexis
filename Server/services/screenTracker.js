'use strict';

/**
 * screenTracker.js
 * ─────────────────────────────────────────────────────────────────
 * Caches the currently detected stock symbol from screen-share scans
 * and decides whether each new frame justifies a Gemini Vision call.
 *
 * The aim is to keep continuous screen monitoring on free local data
 * (Upstox feed + Ollama) and only spend Gemini quota on actual stock
 * switches (≤ 18/day, leaving 2 buffer below the free-tier limit).
 *
 * Public API:
 *   getState()                 → { symbol, detectedAt, lastScanAt, scanCount }
 *   setState(partial)          → mutate state (used for forceScan flag)
 *   shouldScanImage(frame)     → true when a Gemini image call is justified
 *   updateDetectedSymbol(sym)  → record outcome of a Gemini scan
 *   getLiveAnalysis()          → live Upstox summary for the tracked symbol
 *   reset()                    → clear tracked symbol (preserves scanCount)
 * ─────────────────────────────────────────────────────────────────
 */

const upstoxFeed = require('./upstoxFeed');

const SCAN_COOLDOWN_MS    = 60 * 1_000;          // 60s between auto-scans
const DAILY_SCAN_LIMIT    = 18;                  // 2 buffer below Gemini free-tier (20/day)
const RESET_CHECK_INTERVAL = 5 * 60 * 1_000;     // re-check IST date every 5 min

// ─── State ────────────────────────────────────────────────────────

let _state = {
  symbol:     null,
  detectedAt: null,
  lastScanAt: null,
  scanCount:  0,
  forceScan:  false,
};

let _loggedLimit    = false;
let _lastIstDay     = _istDay();
let _resetTimer     = null;

// ─── Helpers ──────────────────────────────────────────────────────

function _istDay() {
  // YYYY-MM-DD in IST (UTC+5:30) — used to detect midnight rollover
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1_000);
  return ist.toISOString().slice(0, 10);
}

function _checkDailyReset() {
  const today = _istDay();
  if (today === _lastIstDay) return;
  console.log(`[ScreenTracker] Daily reset (IST midnight): scanCount ${_state.scanCount} → 0`);
  _state.scanCount = 0;
  _loggedLimit     = false;
  _lastIstDay      = today;
}

// Run a cheap reset check periodically; unref so it doesn't block exit.
if (!_resetTimer) {
  _resetTimer = setInterval(_checkDailyReset, RESET_CHECK_INTERVAL);
  if (typeof _resetTimer.unref === 'function') _resetTimer.unref();
}

// ─── Public API ───────────────────────────────────────────────────

function getState() {
  return {
    symbol:     _state.symbol,
    detectedAt: _state.detectedAt,
    lastScanAt: _state.lastScanAt,
    scanCount:  _state.scanCount,
  };
}

function setState(partial) {
  if (partial && typeof partial === 'object') Object.assign(_state, partial);
}

function shouldScanImage(frame) {
  if (!frame) return false;
  _checkDailyReset();

  // Manual override from force_scan — consumes the flag
  if (_state.forceScan) {
    _state.forceScan = false;
    return true;
  }

  // Daily-limit guard (forceScan still bypasses above)
  if (_state.scanCount >= DAILY_SCAN_LIMIT) {
    if (!_loggedLimit) {
      console.warn(
        `[ScreenTracker] Daily Gemini scan limit reached (${DAILY_SCAN_LIMIT}). ` +
        `Auto-scanning paused; only force_scan requests will hit Gemini until midnight IST.`,
      );
      _loggedLimit = true;
    }
    return false;
  }

  // First scan of the session
  if (!_state.symbol || !_state.lastScanAt) return true;

  // Cooldown expired — allow a re-check (handles silent stock switches)
  if (Date.now() - _state.lastScanAt > SCAN_COOLDOWN_MS) return true;

  return false;
}

function updateDetectedSymbol(symbol) {
  // Always count the API call (even if it returned null/failed) — quota was spent.
  _state.scanCount++;
  _state.lastScanAt = Date.now();

  if (!symbol) {
    // Image was unclear — keep the previously tracked symbol.
    return;
  }

  const sym = String(symbol).toUpperCase();
  if (_state.symbol === sym) return;

  if (_state.symbol) {
    console.log(`[ScreenTracker] Stock changed: ${_state.symbol} → ${sym}`);
  } else {
    console.log(`[ScreenTracker] Stock detected: ${sym}`);
  }
  _state.symbol     = sym;
  _state.detectedAt = Date.now();
}

function getLiveAnalysis() {
  if (!_state.symbol) return null;
  const summary = upstoxFeed.getMarketSummary();
  return summary.find((s) => s.symbol === _state.symbol) ?? null;
}

// Clear the tracked symbol but preserve scanCount — the daily limit is a Gemini
// quota guard, not session state, and resetting it would let any client bypass it.
function reset() {
  _state.symbol     = null;
  _state.detectedAt = null;
  _state.lastScanAt = null;
  _state.forceScan  = false;
  console.log('[ScreenTracker] State reset (scanCount preserved for quota protection).');
}

module.exports = {
  getState,
  setState,
  shouldScanImage,
  updateDetectedSymbol,
  getLiveAnalysis,
  reset,
};
