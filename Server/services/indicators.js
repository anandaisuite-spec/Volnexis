'use strict';

// ─── EMA ─────────────────────────────────────────────────────────

function calculateEMA(prices, period) {
  if (!Array.isArray(prices) || prices.length < period) return null;
  const k   = 2 / (period + 1);
  let   ema = prices.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return Math.round(ema * 100) / 100;
}

// ─── RSI (Wilder's Smoothing) ─────────────────────────────────────

function calculateRSI(prices, period = 14) {
  if (!Array.isArray(prices) || prices.length < period + 1) return null;

  const slice = prices.slice(-Math.min(prices.length, period * 3));
  let avgGain = 0, avgLoss = 0;

  for (let i = 1; i <= period && i < slice.length; i++) {
    const d = slice[i] - slice[i - 1];
    if (d > 0) avgGain += d; else avgLoss -= d;
  }
  avgGain /= period;
  avgLoss /= period;

  for (let i = period + 1; i < slice.length; i++) {
    const d    = slice[i] - slice[i - 1];
    const gain = d > 0 ? d : 0;
    const loss = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  return Math.round((100 - 100 / (1 + avgGain / avgLoss)) * 100) / 100;
}

// ─── Trend (EMA crossover) ────────────────────────────────────────

function getTrend(prices) {
  if (!Array.isArray(prices) || prices.length < 21) return 'sideways';
  const ema9  = calculateEMA(prices, 9);
  const ema21 = calculateEMA(prices, 21);
  if (ema9 === null || ema21 === null) return 'sideways';
  const spread = ((ema9 - ema21) / ema21) * 100;
  if (spread >  0.1) return 'uptrend';
  if (spread < -0.1) return 'downtrend';
  return 'sideways';
}

// ─── Volume analysis ──────────────────────────────────────────────
// history: [{ t, ltp, volume }, …]

function getAverageVolume(history, period = 20) {
  if (!history || history.length < 2) return null;
  const slice = history.slice(-Math.min(period, history.length));
  const total = slice.reduce((s, h) => s + (h.volume ?? 0), 0);
  return Math.round(total / slice.length);
}

// Volume spike: current is >= 1.5× the rolling average
function isVolumeSpike(currentVolume, avgVolume) {
  if (!currentVolume || !avgVolume || avgVolume === 0) return false;
  return currentVolume >= avgVolume * 1.5;
}

// ─── Breakout / breakdown detection ──────────────────────────────
// prices: plain number array
// Breakout: current price > highest of the previous `lookback` prices

function isBreakout(prices, lookback = 20) {
  if (!prices || prices.length < 2) return false;
  const current = prices[prices.length - 1];
  const window  = prices.slice(Math.max(0, prices.length - lookback - 1), prices.length - 1);
  return window.length > 0 && current > Math.max(...window);
}

// Breakdown: current price < lowest of the previous `lookback` prices
function isBreakdown(prices, lookback = 20) {
  if (!prices || prices.length < 2) return false;
  const current = prices[prices.length - 1];
  const window  = prices.slice(Math.max(0, prices.length - lookback - 1), prices.length - 1);
  return window.length > 0 && current < Math.min(...window);
}

// ─── Signal engine ────────────────────────────────────────────────
//
// Priority:
//   1. STRONG_BUY  — breakout + volume spike + uptrend
//   2. STRONG_SELL — breakdown + volume spike + downtrend
//   3. BUY         — uptrend + price > EMA9 + RSI < 60
//   4. HOLD        — uptrend + price > EMA9 + RSI 60–75 (momentum fading)
//   5. SELL        — downtrend + price < EMA9 + RSI > 40
//   6. RSI extreme — RSI > 75 → SELL  |  RSI < 25 → BUY
//   7. WAIT        — no clear edge
//   0. INSUFFICIENT — indicators not yet warmed up
//
// Safety: STRONG_BUY requires confirmed volume spike (no spike → falls to BUY)
//         STRONG_SELL requires confirmed volume spike (no spike → falls to SELL)

function generateSignal({ price, rsi, ema9, ema21, trend, volume, history }) {
  if (rsi === null || ema9 === null || ema21 === null) return 'INSUFFICIENT';

  // Derived from history
  const ltpArr    = (history ?? []).map((h) => h.ltp);
  const avgVolume = getAverageVolume(history);
  const volSpike  = isVolumeSpike(volume, avgVolume);
  const breakout  = isBreakout(ltpArr);
  const breakdown = isBreakdown(ltpArr);

  // 1 + 2: Strong signals — require volume confirmation
  if (breakout  && volSpike && trend === 'uptrend')   return 'STRONG_BUY';
  if (breakdown && volSpike && trend === 'downtrend') return 'STRONG_SELL';

  // 3: Normal BUY
  if (trend === 'uptrend'   && price > ema9 && rsi < 60) return 'BUY';

  // 4: HOLD — uptrend confirmed but momentum cooling
  if (trend === 'uptrend'   && price > ema9 && rsi >= 60 && rsi <= 75) return 'HOLD';

  // 5: Normal SELL
  if (trend === 'downtrend' && price < ema9 && rsi > 40)  return 'SELL';

  // 6: RSI extremes override
  if (rsi > 75) return 'SELL';
  if (rsi < 25) return 'BUY';

  return 'WAIT';
}

module.exports = {
  calculateEMA, calculateRSI, getTrend,
  getAverageVolume, isVolumeSpike,
  isBreakout, isBreakdown,
  generateSignal,
};
