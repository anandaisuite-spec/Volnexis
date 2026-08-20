'use strict';

const r2 = (v) => Math.round(v * 100) / 100;

// ─── Stop-loss ────────────────────────────────────────────────────
// Uptrend:   trail 2% below price (let winners run)
// Downtrend: set 2% above price  (short stop)
// Sideways:  tight 1% below price

function calculateStopLoss({ price, trend }) {
  if (!price || price <= 0) return null;
  if (trend === 'uptrend')   return r2(price * 0.98);
  if (trend === 'downtrend') return r2(price * 1.02);
  return r2(price * 0.99);
}

// ─── Target ───────────────────────────────────────────────────────
// Uptrend:   3% upside
// Downtrend: 3% downside (short target)
// Sideways:  1% conservative upside

function calculateTarget({ price, trend }) {
  if (!price || price <= 0) return null;
  if (trend === 'uptrend')   return r2(price * 1.03);
  if (trend === 'downtrend') return r2(price * 0.97);
  return r2(price * 1.01);
}

// ─── Risk/reward ratio ────────────────────────────────────────────

function calculateRiskReward({ price, stopLoss, target }) {
  if (!price || !stopLoss || !target) return null;
  const risk   = Math.abs(price - stopLoss);
  const reward = Math.abs(target - price);
  if (risk === 0) return null;
  return r2(reward / risk);
}

// ─── Trade decision builder ───────────────────────────────────────
// Combines indicators + risk params into a single structured output.
// Safety rules:
//   • BUY without a stopLoss  → downgrade to WAIT
//   • INSUFFICIENT data       → return WAIT with risk levels attached
//   • price = 0 / null        → return WAIT, nulls throughout

function buildTradeDecision({ symbol, exchange, price, trend, rsi, ema9, ema21, signal, volume }) {
  const stopLoss = calculateStopLoss({ price, trend });
  const target   = calculateTarget({ price, trend });
  const rr       = calculateRiskReward({ price, stopLoss, target });

  // Degrade to WAIT when data is not ready or entry has no protection
  let safeSignal = signal ?? 'WAIT';
  if (!price || safeSignal === 'INSUFFICIENT') safeSignal = 'WAIT';
  if (safeSignal === 'BUY' && !stopLoss)       safeSignal = 'WAIT';
  if (safeSignal === 'SELL' && rsi === null)    safeSignal = 'WAIT';

  return {
    symbol:      symbol   ?? 'UNKNOWN',
    exchange:    exchange ?? 'NSE_EQ',
    price:       price    ?? 0,
    trend:       trend    ?? 'sideways',
    rsi:         rsi      ?? null,
    ema9:        ema9     ?? null,
    ema21:       ema21    ?? null,
    signal:      safeSignal,
    stopLoss,
    target,
    riskReward:  rr,
    volume:      volume   ?? 0,
  };
}

module.exports = { calculateStopLoss, calculateTarget, calculateRiskReward, buildTradeDecision };
