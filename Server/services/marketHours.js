'use strict';

/**
 * marketHours.js
 * ─────────────────────────────────────────────────────────────────
 * Single source of truth for NSE/BSE market hours (Mon–Fri
 * 09:15–15:30 IST) and the human-readable status line injected into
 * every AI prompt.
 *
 * Pure module — no imports from other Volnexis services, so anything
 * (routes, feeds, pollers, AI) can require it without circular deps.
 * ─────────────────────────────────────────────────────────────────
 */

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

const OPEN_MIN    = 9 * 60 + 15;   // 09:15 IST
const CLOSE_MIN   = 15 * 60 + 30;  // 15:30 IST
const CAUTION_MIN = 14 * 60;       // 14:00 IST — approach-to-close window start

const DAY_NAMES   = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Now" shifted to IST so plain UTC getters read IST wall-clock values.
function _istNow() { return new Date(Date.now() + IST_OFFSET_MS); }

// True during NSE/BSE trading hours: Mon–Fri 09:15–15:30 IST.
function isMarketOpen() {
  const ist = _istNow();
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return mins >= OPEN_MIN && mins < CLOSE_MIN;
}

// True on trading days from 14:00 IST until the 15:30 close — the window
// where liquidity/volatility risk rises as the close approaches. False
// once the market is closed (closed-market handling takes over then).
function isApproachingClose() {
  const ist = _istNow();
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return mins >= CAUTION_MIN && mins < CLOSE_MIN;
}

// e.g. "14:42 IST, Wednesday 11 Jun 2026"
function getISTTimeString() {
  const ist = _istNow();
  const hh  = String(ist.getUTCHours()).padStart(2, '0');
  const mm  = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} IST, ${DAY_NAMES[ist.getUTCDay()]} ${ist.getUTCDate()} ${MONTH_NAMES[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

// Name of the next weekday strictly after the given IST date.
function _nextOpenWeekday(ist) {
  let add = 1;
  while (true) {
    const d = (ist.getUTCDay() + add) % 7;
    if (d !== 0 && d !== 6) return DAY_NAMES[d];
    add++;
  }
}

// One line for AI prompt injection — computed per call, never cached.
function getMarketStatusLine() {
  const istTime = getISTTimeString();
  if (isMarketOpen()) {
    return `Current time: ${istTime}. NSE/BSE market is OPEN (closes 15:30 IST).`;
  }

  const ist  = _istNow();
  const day  = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();

  if (day !== 0 && day !== 6 && mins < OPEN_MIN) {
    return `Current time: ${istTime}. NSE/BSE market is CLOSED (opens 09:15 IST today).`;
  }
  return `Current time: ${istTime}. NSE/BSE market is CLOSED (next open: ${_nextOpenWeekday(ist)} 09:15 IST). All prices are last-close values from the previous session.`;
}

module.exports = { isMarketOpen, isApproachingClose, getISTTimeString, getMarketStatusLine, IST_OFFSET_MS };
