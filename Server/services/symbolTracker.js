'use strict';

/**
 * symbolTracker.js
 * ─────────────────────────────────────────────────────────────────
 * Round-robins the watchlist every 15s, computes pure-math indicators
 * (RSI, MACD, EMA, ATR) via indicatorEngine, derives a BUY/SELL/WAIT
 * signal, and broadcasts AI_SIGNAL to all /ai-voice clients.
 * No LLM is called — explanation is on-demand only.
 *
 * Public API:
 *   start(symbols?, intervalMs?)   begin the scan loop
 *   stop()                         stop the loop
 *   getStats()                     { cacheSize, running, symbols, pointer }
 * ─────────────────────────────────────────────────────────────────
 */

const { computeIndicators, buildAdvancedBlock } = require('./indicatorEngine');
const { broadcastSignal }   = require('./aiWsService');
const marketData            = require('./marketDataService');
const { seedAll }           = require('./candleSeeder');
const { riskLabel, deriveConfidence } = require('./indicatorService');

const SYMBOL_CACHE_MS    = 60 * 1_000;          // skip if computed within 60s
const RESET_CHECK_MS     = 5  * 60 * 1_000;     // check IST midnight every 5 min
const DEFAULT_INTERVAL   = 15 * 1_000;          // 15s between round-robin ticks

// Default watchlist — the 10 stocks the tracker scans round-robin.
// TMPV = Tata Motors Passenger Vehicles (post-demerger), ETERNAL = ex-Zomato.
const DEFAULT_SYMBOLS = [
  'RELIANCE', 'TCS', 'INFY', 'HDFCBANK',
  'ICICIBANK', 'SBIN', 'BAJFINANCE', 'WIPRO',
  'TMPV', 'ETERNAL',
];

// ─── State ────────────────────────────────────────────────────────

let _symbols    = [...DEFAULT_SYMBOLS];
let _pointer    = 0;              // round-robin cursor
let _running    = false;
let _scanTimer  = null;
let _resetTimer = null;
let _lastIstDay = _istDay();

// symbol → { analyzedAt: number, result: object }
const _cache = new Map();

// ─── Helpers ──────────────────────────────────────────────────────

function _istDay() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1_000);
  return ist.toISOString().slice(0, 10);
}

function _checkDailyReset() {
  const today = _istDay();
  if (today === _lastIstDay) return;
  _cache.clear();
  _lastIstDay = today;
  console.log('[Tracker] Daily reset (IST midnight): cache cleared.');
}

/**
 * Pull the last 100 candles from the marketDataService candle store.
 * Returns [] if the store doesn't expose them or fewer than 20 exist.
 */
function _getCandles(symbol) {
  try {
    // marketDataService keeps _history[ticker] as arrays of candle tuples
    // [dateStr, O, H, L, C, V, 0] — convert to { open, high, low, close, volume }
    const raw = marketData.getCandleHistory(symbol);
    if (!Array.isArray(raw) || raw.length < 20) return [];
    return raw.slice(-100).map((c) => ({
      open:   c[1],
      high:   c[2],
      low:    c[3],
      close:  c[4],
      volume: c[5] ?? 0,
    }));
  } catch {
    return [];
  }
}

// ─── Pure-math signal derivation (no LLM) ────────────────────────
// LLM explanation is on-demand via aiAnalysisService; background loop is math only.

function _deriveSignal(ind) {
  const { rsi14, macd, trend } = ind;
  if (trend === 'bullish' && rsi14 < 60 && macd.histogram > 0) return 'BUY';
  if (trend === 'bearish' && rsi14 > 40 && macd.histogram < 0) return 'SELL';
  if (rsi14 > 75) return 'SELL';
  if (rsi14 < 25) return 'BUY';
  return 'WAIT';
}

function _buildSignalPayload(symbol, candles, ind) {
  const last       = candles[candles.length - 1];
  const prev       = candles.length > 1 ? candles[candles.length - 2] : last;
  const ltp        = last.close;
  const atr        = ind.atr14 || 0;
  const stopLoss   = Math.round((ltp - atr * 1.5) * 100) / 100;
  const target     = Math.round((ltp + atr * 3.0) * 100) / 100;
  const rr         = atr > 0 ? Math.round((atr * 3.0) / (atr * 1.5) * 10) / 10 : null;
  const volSpike   = ind.volumeAvg20 > 0 && ind.currentVolume >= ind.volumeAvg20 * 1.5;
  const signal     = _deriveSignal(ind);

  // Real computed values, same formulas already used by analyzeTradeSetup
  // (indicatorService.js) — ATR-relative volatility for risk, RSI +
  // candle-to-candle change magnitude for confidence. No LLM, no guess.
  const changeAbs = prev.close > 0 ? Math.abs((ltp - prev.close) / prev.close) * 100 : 0;
  const risk       = riskLabel(atr, ltp).replace(/\s*Risk$/, ''); // "High Risk" → "High"
  const confidence = deriveConfidence(ind.rsi14, changeAbs, signal);

  return {
    symbol,
    signal,
    rsi:         ind.rsi14,
    trend:       ind.trend,
    macd:        ind.macd.histogram,
    ema20:       ind.ema20,
    ema50:       ind.ema50,
    atr:         atr,
    ltp,
    stopLoss,
    target,
    rr,
    risk,
    confidence,
    volumeSpike: volSpike,
    candleCount: candles.length,
    // Structured all-math block for the Advanced signal card.
    advanced:    buildAdvancedBlock(candles, ind, { entry: ltp, stopLoss, target }),
    ts:          Date.now(),
  };
}

// ─── Core scan tick ───────────────────────────────────────────────

function _tick() {
  _checkDailyReset();
  if (_symbols.length === 0) return;

  // Round-robin: advance pointer
  const symbol = _symbols[_pointer % _symbols.length];
  _pointer = (_pointer + 1) % _symbols.length;

  // Cache guard — skip if computed within SYMBOL_CACHE_MS
  const cached = _cache.get(symbol);
  if (cached && Date.now() - cached.analyzedAt < SYMBOL_CACHE_MS) return;

  const candles = _getCandles(symbol);
  if (candles.length < 20) {
    console.log(`[Tracker] ${symbol} — insufficient candle data (<20), skipping`);
    return;
  }

  // Pure math — no LLM call
  const ind     = computeIndicators(candles);
  const payload = _buildSignalPayload(symbol, candles, ind);

  _cache.set(symbol, { analyzedAt: Date.now(), result: payload });

  broadcastSignal({ type: 'AI_SIGNAL', ...payload });
  console.log(`[SignalWS] broadcast AI_SIGNAL for ${symbol} (signal: ${payload.signal}, RSI: ${payload.rsi})`);
}

// ─── Public API ───────────────────────────────────────────────────

/**
 * start
 *
 * @param {string[]} [symbols]     Override the default watchlist.
 * @param {number}   [intervalMs]  Tick interval in ms (default 15 000).
 */
function start(symbols, intervalMs = DEFAULT_INTERVAL) {
  if (_running) {
    console.log('[Tracker] Already running. Call stop() first to reconfigure.');
    return;
  }

  if (Array.isArray(symbols) && symbols.length > 0) {
    _symbols = symbols.map((s) => String(s).toUpperCase());
  }

  _pointer = 0;
  _running = true;

  _scanTimer = setInterval(_tick, intervalMs);
  if (typeof _scanTimer.unref === 'function') _scanTimer.unref();

  // Midnight reset checker
  if (!_resetTimer) {
    _resetTimer = setInterval(_checkDailyReset, RESET_CHECK_MS);
    if (typeof _resetTimer.unref === 'function') _resetTimer.unref();
  }

  console.log(`[Tracker] Started. Symbols: [${_symbols.join(', ')}] | Interval: ${intervalMs}ms`);

  // Seed historical candle data after 15s — gives Upstox auth time to complete
  // before the first historical API call needs a valid JWT token.
  setTimeout(() => {
    seedAll(_symbols).catch((err) =>
      console.error('[Tracker] Historical seed failed:', err.message),
    );
  }, 15_000);
}

function stop() {
  if (_scanTimer)  { clearInterval(_scanTimer);  _scanTimer  = null; }
  if (_resetTimer) { clearInterval(_resetTimer); _resetTimer = null; }
  _running = false;
  console.log('[Tracker] Stopped.');
}

/**
 * Latest computed signal payload for a symbol, or null when the tracker
 * hasn't scanned it (only the watchlist is scanned) or the cached entry
 * has gone stale. Read-only accessor — callers must treat a null as
 * "not computed", never substitute a fabricated value.
 *
 * @param {string} symbol
 * @param {number} [maxAgeMs]  freshness bound (default: one full scan cycle)
 * @returns {object|null}
 */
function getLatestSignal(symbol, maxAgeMs = SYMBOL_CACHE_MS * 5) {
  if (!symbol) return null;
  const entry = _cache.get(String(symbol).toUpperCase());
  if (!entry) return null;
  if (Date.now() - entry.analyzedAt > maxAgeMs) return null;
  return entry.result ?? null;
}

function getStats() {
  return {
    cacheSize: _cache.size,
    running:   _running,
    symbols:   [..._symbols],
    pointer:   _pointer,
  };
}

module.exports = { start, stop, getStats, getLatestSignal };
