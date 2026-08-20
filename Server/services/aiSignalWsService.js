'use strict';

/**
 * aiSignalWsService.js
 * ─────────────────────────────────────────────────────────────────
 * WebSocket push service for live AI analysis alerts.
 *
 * Call processCandles(symbol, candles) when a new candle batch
 * arrives. The service runs getAnalysis() and broadcasts an
 * AI_SIGNAL message only when the trend or bias has changed from
 * the last push, with a 10-second per-symbol cooldown.
 *
 * Broadcast format:
 *   { type: 'AI_SIGNAL', symbol, explanation, bias, indicators, provider, timestamp }
 *
 * Public API:
 *   registerClient(ws)            add a WebSocket client
 *   removeClient(ws)              remove a WebSocket client
 *   processCandles(symbol, candles) trigger analysis + conditional push
 * ─────────────────────────────────────────────────────────────────
 */

const { getAnalysis }   = require('./aiAnalysisService');
const { buildPrompt }   = require('./signalBuilder');  // only for bias extraction
const { computeIndicators } = require('./indicatorEngine');

const COOLDOWN_MS = 10_000;   // minimum gap between pushes per symbol

// ─── State ────────────────────────────────────────────────────────

const _clients  = new Set();   // connected WebSocket instances
const _lastPush = new Map();   // symbol → { trend, bias, pushedAt }

// ─── Helpers ──────────────────────────────────────────────────────

/**
 * Derive bias string from indicators (mirrors signalBuilder._bias logic).
 * Kept local so this module has no circular dependency on signalBuilder.
 */
function _deriveBias(indicators) {
  const { rsi14, macd, trend } = indicators;
  let score = 0;
  if (trend === 'bullish') score += 2;
  if (trend === 'bearish') score -= 2;
  if (macd.histogram > 0)  score += 1;
  if (macd.histogram < 0)  score -= 1;
  if (rsi14 > 55)          score += 1;
  if (rsi14 < 45)          score -= 1;
  if (score >= 2)  return 'bullish';
  if (score <= -2) return 'bearish';
  return 'neutral';
}

function _safeSend(ws, obj) {
  try {
    if (ws.readyState === 1 /* OPEN */) ws.send(JSON.stringify(obj));
  } catch (err) {
    console.error('[AISignalWS] Send error:', err.message);
  }
}

function _broadcast(payload) {
  const msg = JSON.stringify(payload);
  for (const ws of _clients) {
    try {
      if (ws.readyState === 1) ws.send(msg);
    } catch (err) {
      console.error('[AISignalWS] Broadcast error:', err.message);
    }
  }
}

// ─── Public API ───────────────────────────────────────────────────

function registerClient(ws) {
  _clients.add(ws);
  console.log(`[AISignalWS] Client registered (total: ${_clients.size})`);
}

function removeClient(ws) {
  _clients.delete(ws);
  console.log(`[AISignalWS] Client removed (total: ${_clients.size})`);
}

/**
 * processCandles
 *
 * Called externally when a new candle batch arrives for a symbol.
 * Runs analysis and conditionally broadcasts if:
 *   • trend or bias has changed since last push, AND
 *   • at least COOLDOWN_MS has elapsed since last push for this symbol.
 *
 * @param {string} symbol
 * @param {Array<{open, high, low, close, volume}>} candles
 */
async function processCandles(symbol, candles) {
  if (_clients.size === 0) return;   // nobody listening — skip AI call

  // Pre-compute indicators synchronously to check change before AI call
  const indicators = computeIndicators(candles);
  const newBias    = _deriveBias(indicators);
  const newTrend   = indicators.trend;
  const now        = Date.now();

  const last = _lastPush.get(symbol);

  // Cooldown guard
  if (last && now - last.pushedAt < COOLDOWN_MS) return;

  // Change guard — skip if same trend and same bias since last push
  if (last && last.trend === newTrend && last.bias === newBias) return;

  // Conditions met — run full AI analysis
  let result;
  try {
    result = await getAnalysis(symbol, candles);
  } catch (err) {
    console.error(`[AISignalWS] Analysis failed for ${symbol}:`, err.message);
    return;
  }

  // Record push state
  _lastPush.set(symbol, { trend: newTrend, bias: newBias, pushedAt: Date.now() });

  // Broadcast
  _broadcast({
    type:        'AI_SIGNAL',
    symbol:      result.symbol,
    explanation: result.explanation,
    bias:        newBias,
    indicators:  result.indicators,
    provider:    result.provider,
    timestamp:   result.timestamp,
  });

  console.log(`[AISignalWS] Pushed AI_SIGNAL for ${symbol} (bias: ${newBias}, provider: ${result.provider})`);
}

module.exports = { registerClient, removeClient, processCandles };
