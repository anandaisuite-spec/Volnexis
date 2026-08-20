'use strict';

/**
 * intradayPicks.js
 * ─────────────────────────────────────────────────────────────────
 * Computed intraday-activity ranking over the tracked Nifty 50
 * universe. Pure math over in-memory caches — no LLM, no API calls.
 *
 * This is an activity ranking ("stocks showing intraday activity"),
 * NOT trading advice or a recommendation list.
 *
 * Score (0–100) = weighted sum of normalized components:
 *   35% range activity   (high-low as % of prevClose, min-max normalized)
 *   25% volume signal    (raw day volume, min-max normalized)
 *   25% trend clarity    (EMA20/EMA50 separation — direction-agnostic)
 *   15% momentum         (|changePct|, min-max normalized)
 *
 * Missing components contribute 0 — values are never invented.
 * Result cached in-module for 30s, recomputed lazily on request.
 * ─────────────────────────────────────────────────────────────────
 */

const marketHours = require('./marketHours');
const marketData  = require('./marketDataService');

const CACHE_TTL_MS = 30_000;
// EMA20/EMA50 separation ≥ this % of price counts as maximum trend clarity.
const TREND_SEP_FULL_PCT = 1.5;

let _cache   = null;
let _cacheAt = 0;

// Min-max normalize v against arr → [0, 1]. Flat universe → 0.5 for all.
function _norm(v, arr) {
  if (v == null || arr.length === 0) return 0;
  const mn = Math.min(...arr);
  const mx = Math.max(...arr);
  return mx > mn ? (v - mn) / (mx - mn) : 0.5;
}

function computePicks() {
  if (_cache && Date.now() - _cacheAt < CACHE_TTL_MS) return _cache;

  const eqCache = global.equityQuoteCache ?? {};
  const rows = [];

  for (const [symbol, q] of Object.entries(eqCache)) {
    if (!q?.ltp || !q?.prevClose || q.prevClose <= 0) continue;

    const rangePct = (q.high != null && q.low != null && q.high >= q.low)
      ? ((q.high - q.low) / q.prevClose) * 100
      : null;

    let ind = null;
    try { ind = marketData.getLatestIndicators(symbol); } catch { /* warming up */ }

    rows.push({
      symbol,
      ltp:       q.ltp,
      changePct: q.changePct ?? null,
      volume:    q.volume    ?? null,
      rangePct,
      ind,
    });
  }

  // Universe-wide normalizer inputs
  const rangeVals = rows.map((r) => r.rangePct).filter((v) => v != null);
  const volVals   = rows.map((r) => r.volume).filter((v) => v != null && v > 0);
  const momVals   = rows.map((r) => Math.abs(r.changePct ?? 0));
  const volAvg    = volVals.length ? volVals.reduce((s, v) => s + v, 0) / volVals.length : 0;

  const picks = rows.map((r) => {
    const rangeN = r.rangePct != null ? _norm(r.rangePct, rangeVals) : 0;
    const volN   = r.volume != null && r.volume > 0 ? _norm(r.volume, volVals) : 0;

    // Trend clarity — EMA separation relative to price; direction-agnostic
    // (a clean downtrend is just as tradeable intraday as a clean uptrend).
    let trendN   = 0;
    let trendDir = null;
    if (r.ind && r.ind.ema20 != null && r.ind.ema50 != null && r.ltp > 0) {
      const sepPct = (Math.abs(r.ind.ema20 - r.ind.ema50) / r.ltp) * 100;
      trendN   = Math.min(1, sepPct / TREND_SEP_FULL_PCT);
      trendDir = r.ind.ema20 > r.ind.ema50 ? 'up' : 'down';
    }

    const momN  = _norm(Math.abs(r.changePct ?? 0), momVals);
    const score = Math.round(100 * (0.35 * rangeN + 0.25 * volN + 0.25 * trendN + 0.15 * momN));

    // Factual reasons from the highest-weighted components — no advice verbs.
    const comps = [
      { w: 0.35 * rangeN, text: r.rangePct != null ? `${r.rangePct.toFixed(1)}% intraday range` : null },
      { w: 0.25 * volN,   text: r.volume && volAvg && r.volume > volAvg ? 'Volume above universe average' : null },
      { w: 0.25 * trendN, text: trendDir
          ? (trendDir === 'up' ? 'Clear uptrend (EMA20 > EMA50)' : 'Clear downtrend (EMA20 < EMA50)')
          : null },
      { w: 0.15 * momN,   text: r.changePct != null
          ? `${r.changePct >= 0 ? 'Up' : 'Down'} ${Math.abs(r.changePct).toFixed(2)}% today`
          : null },
    ]
      .filter((c) => c.text && c.w > 0)
      .sort((a, b) => b.w - a.w);

    return {
      symbol:    r.symbol,
      ltp:       r.ltp,
      changePct: r.changePct,
      score,
      reasons:   comps.slice(0, 3).map((c) => c.text),
    };
  }).sort((a, b) => b.score - a.score);

  _cache = {
    picks,
    generatedAt: new Date().toISOString(),
    isLive:      marketHours.isMarketOpen(),
  };
  _cacheAt = Date.now();
  return _cache;
}

module.exports = { computePicks };
