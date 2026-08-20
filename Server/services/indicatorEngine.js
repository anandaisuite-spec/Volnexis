'use strict';

/**
 * indicatorEngine.js
 * ─────────────────────────────────────────────────────────────────
 * Pure computation module — no AI, no HTTP calls, no side effects.
 * Accepts an array of OHLCV candle objects and returns a flat
 * indicator payload that signalBuilder.js can consume directly.
 *
 * Candle format:  { open, high, low, close, volume }
 * All formulas written from scratch — no external libraries.
 *
 * Public API:
 *   computeIndicators(candles)  → indicator object
 * ─────────────────────────────────────────────────────────────────
 */

// ─── Helpers ──────────────────────────────────────────────────────

function _round(v, d = 2) {
  return Number(Number(v).toFixed(d));
}

function _closes(candles) { return candles.map((c) => c.close); }
function _highs(candles)  { return candles.map((c) => c.high);  }
function _lows(candles)   { return candles.map((c) => c.low);   }

// ─── EMA ──────────────────────────────────────────────────────────

function _ema(data, period) {
  if (!data || data.length < period) return null;
  const k = 2 / (period + 1);
  let ema  = data.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < data.length; i++) {
    ema = data[i] * k + ema * (1 - k);
  }
  return _round(ema, 4);
}

// ─── RSI (Wilder smoothing) ────────────────────────────────────────

function _rsi(closes, period = 14) {
  if (closes.length < period + 1) return 50;

  const changes = [];
  for (let i = 1; i < closes.length; i++) changes.push(closes[i] - closes[i - 1]);

  let avgGain = 0, avgLoss = 0;
  for (let i = 0; i < period; i++) {
    if (changes[i] >= 0) avgGain += changes[i];
    else                 avgLoss += Math.abs(changes[i]);
  }
  avgGain /= period;
  avgLoss /= period;

  for (let i = period; i < changes.length; i++) {
    const gain = changes[i] >= 0 ? changes[i] : 0;
    const loss = changes[i] <  0 ? Math.abs(changes[i]) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  return _round(100 - 100 / (1 + avgGain / avgLoss), 2);
}

// ─── MACD (12 / 26 / 9) ───────────────────────────────────────────

function _macd(closes) {
  const fallback = { line: 0, signal: 0, histogram: 0 };
  if (closes.length < 35) return fallback;

  // Build MACD line series
  const macdSeries = [];
  for (let i = 25; i < closes.length; i++) {
    const slice = closes.slice(0, i + 1);
    const ema12 = _ema(slice, 12);
    const ema26 = _ema(slice, 26);
    if (ema12 !== null && ema26 !== null) macdSeries.push(ema12 - ema26);
  }

  if (macdSeries.length < 9) return fallback;

  const line     = macdSeries[macdSeries.length - 1];
  const sigLine  = _ema(macdSeries, 9) ?? 0;
  return {
    line:      _round(line,            4),
    signal:    _round(sigLine,         4),
    histogram: _round(line - sigLine,  4),
  };
}

// ─── ATR (Wilder, 14-period) ──────────────────────────────────────

function _atr(highs, lows, closes, period = 14) {
  if (closes.length < period + 1) return 0;

  const tr = [];
  for (let i = 1; i < closes.length; i++) {
    tr.push(Math.max(
      highs[i]  - lows[i],
      Math.abs(highs[i]  - closes[i - 1]),
      Math.abs(lows[i]   - closes[i - 1]),
    ));
  }

  let atr = tr.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < tr.length; i++) {
    atr = (atr * (period - 1) + tr[i]) / period;
  }
  return _round(atr, 2);
}

// ─── Volume average (20-period SMA) ───────────────────────────────

function _volumeAvg(volumes, period = 20) {
  if (!volumes || volumes.length < period) return 0;
  const slice = volumes.slice(-period);
  return _round(slice.reduce((s, v) => s + v, 0) / period, 0);
}

// ─── Trend from EMA crossover ─────────────────────────────────────

function _trend(ema20, ema50) {
  if (ema20 === null || ema50 === null) return 'neutral';
  if (ema20 > ema50) return 'bullish';
  if (ema20 < ema50) return 'bearish';
  return 'neutral';
}

// ─── Supertrend (10-period ATR, ×3 multiplier — standard defaults) ─
// Classic band-flip algorithm: price closing above the final upper band
// flips bullish; below the final lower band flips bearish.

function _supertrend(highs, lows, closes, period = 10, multiplier = 3) {
  if (closes.length < period + 2) return { bullish: null, value: null };

  // True range series
  const tr = [];
  for (let i = 1; i < closes.length; i++) {
    tr.push(Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i]  - closes[i - 1]),
    ));
  }
  // Wilder ATR series aligned to closes[i] for i >= period
  const atrSeries = [];
  let atr = tr.slice(0, period).reduce((s, v) => s + v, 0) / period;
  atrSeries.push(atr);
  for (let i = period; i < tr.length; i++) {
    atr = (atr * (period - 1) + tr[i]) / period;
    atrSeries.push(atr);
  }

  let finalUpper = null, finalLower = null, bullish = true, value = null;
  for (let k = 0; k < atrSeries.length; k++) {
    const i   = k + period;               // index into candles
    const mid = (highs[i] + lows[i]) / 2;
    const basicUpper = mid + multiplier * atrSeries[k];
    const basicLower = mid - multiplier * atrSeries[k];

    finalUpper = (finalUpper === null || basicUpper < finalUpper || closes[i - 1] > finalUpper)
      ? basicUpper : finalUpper;
    finalLower = (finalLower === null || basicLower > finalLower || closes[i - 1] < finalLower)
      ? basicLower : finalLower;

    if (bullish) {
      if (closes[i] < finalLower) bullish = false;
    } else {
      if (closes[i] > finalUpper) bullish = true;
    }
    value = bullish ? finalLower : finalUpper;
  }
  return { bullish, value: value !== null ? _round(value, 2) : null };
}

// ─── VWAP over the supplied candle window ─────────────────────────
// Σ(typicalPrice × volume) / Σ(volume). The candle store is an intraday
// rolling window (seeded 1-min history + live updates), so this is a
// windowed VWAP, not a strict exchange session VWAP — honest but noted.

function _vwap(candles) {
  let pv = 0, vol = 0;
  for (const c of candles) {
    const v = c.volume ?? 0;
    if (v <= 0) continue;
    pv  += ((c.high + c.low + c.close) / 3) * v;
    vol += v;
  }
  return vol > 0 ? _round(pv / vol, 2) : null;
}

// ─── Resistance / breakout detection ─────────────────────────────
// Resistance = highest high of the lookback window EXCLUDING the most
// recent candle (so the current candle can legitimately break it).
// breakout = last close strictly above that level.

function _resistance(highs, closes, lookback = 20) {
  if (highs.length < lookback + 1) return { level: null, breakout: null };
  const window = highs.slice(-(lookback + 1), -1);
  const level  = Math.max(...window);
  const last   = closes[closes.length - 1];
  return { level: _round(level, 2), breakout: last > level };
}

// ─── Public API ───────────────────────────────────────────────────

/**
 * computeIndicators
 *
 * @param {Array<{open, high, low, close, volume}>} candles  Oldest → newest.
 * @returns {{
 *   rsi14:         number,
 *   macd:          { line: number, signal: number, histogram: number },
 *   ema20:         number|null,
 *   ema50:         number|null,
 *   atr14:         number,
 *   volumeAvg20:   number,
 *   currentVolume: number,
 *   trend:         'bullish'|'bearish'|'neutral',
 * }}
 */
function computeIndicators(candles) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return {
      rsi14:         50,
      macd:          { line: 0, signal: 0, histogram: 0 },
      ema20:         null,
      ema50:         null,
      atr14:         0,
      volumeAvg20:   0,
      currentVolume: 0,
      trend:         'neutral',
    };
  }

  const closes  = _closes(candles);
  const highs   = _highs(candles);
  const lows    = _lows(candles);
  const volumes = candles.map((c) => c.volume ?? 0);

  const ema20 = _ema(closes, 20);
  const ema50 = _ema(closes, 50);

  return {
    rsi14:         _rsi(closes, 14),
    macd:          _macd(closes),
    ema20,
    ema50,
    atr14:         _atr(highs, lows, closes, 14),
    volumeAvg20:   _volumeAvg(volumes, 20),
    currentVolume: volumes[volumes.length - 1] ?? 0,
    trend:         _trend(ema20, ema50),
    supertrend:    _supertrend(highs, lows, closes),
    vwap:          _vwap(candles),
    resistance:    _resistance(highs, closes),
  };
}

// ─── Advanced signal block ────────────────────────────────────────
// Structured, all-real-math payload for the Advanced signal card.
// Every value is computed from the candle series — no LLM output here.
//
// Risk-label thresholds (FLAGGED FOR REVIEW — adjust if these don't
// match how you want risk graded): risk is the stop-loss distance as a
// percentage of entry (i.e. how much of the position you lose if the
// stop is hit):
//   ≤ 1.0%  → Low
//   ≤ 2.5%  → Medium
//   > 2.5%  → High

function buildAdvancedBlock(candles, ind, { entry, stopLoss, target }) {
  const ltp  = candles[candles.length - 1]?.close ?? null;
  const hist = ind.macd?.histogram ?? 0;

  // RR from the actual entry/SL/target distances.
  const slDist = entry != null && stopLoss != null ? Math.abs(entry - stopLoss) : null;
  const tpDist = entry != null && target   != null ? Math.abs(target - entry)   : null;
  const rrRatio = slDist > 0 && tpDist != null ? _round(tpDist / slDist, 2) : null;

  const slDistPct = slDist != null && entry > 0 ? (slDist / entry) * 100 : null;
  const riskLevel = slDistPct == null ? null
    : slDistPct <= 1.0 ? 'Low'
    : slDistPct <= 2.5 ? 'Medium'
    : 'High';

  return {
    trend: {
      ema20GtEma50:      ind.ema20 != null && ind.ema50 != null ? ind.ema20 > ind.ema50 : null,
      ema20:             ind.ema20,
      ema50:             ind.ema50,
      supertrendBullish: ind.supertrend?.bullish ?? null,
      supertrendValue:   ind.supertrend?.value   ?? null,
    },
    momentum: {
      rsi:           ind.rsi14,
      macdCrossover: hist > 0 ? 'bullish' : hist < 0 ? 'bearish' : 'neutral',
      macdHistogram: hist,
    },
    volume: {
      vwap:        ind.vwap,
      vwapSupport: ind.vwap != null && ltp != null ? ltp >= ind.vwap : null,
      volumeSpike: ind.volumeAvg20 > 0 && ind.currentVolume >= ind.volumeAvg20 * 1.5,
      volumeVsAvg: ind.volumeAvg20 > 0 ? _round(ind.currentVolume / ind.volumeAvg20, 2) : null,
    },
    structure: {
      breakoutLevel: ind.resistance?.level    ?? null,
      breakout:      ind.resistance?.breakout ?? null,
    },
    risk: {
      rrRatio,
      riskLevel,
      slDistancePct: slDistPct != null ? _round(slDistPct, 2) : null,
    },
  };
}

module.exports = { computeIndicators, buildAdvancedBlock };
