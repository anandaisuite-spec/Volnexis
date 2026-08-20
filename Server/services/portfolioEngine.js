'use strict';

const r2         = (v) => Math.round(v * 100) / 100;
const tradeStore = require('./tradeStore');

// ─── Risk config ──────────────────────────────────────────────────

const RISK_CONFIG = {
  totalCapital:  100_000,  // ₹ total trading capital (adjustable)
  riskPerTrade:  0.01,     // 1% capital at risk per trade
  maxPositions:  5,        // maximum concurrent open positions
  minRR:         1.5,      // minimum acceptable risk-reward ratio
  maxExposure:   0.30,     // max 30% of capital deployed at once
};

// ─── Portfolio state (global — shared across modules) ─────────────

if (!global.portfolio) {
  global.portfolio = {
    openPositions: [],  // [{ symbol, entry, stopLoss, target, quantity, capitalUsed }]
    usedCapital:   0,
  };
}

// ─── Position sizing ──────────────────────────────────────────────

function calculatePositionSize({ capital, riskPerTrade, entry, stopLoss }) {
  const riskAmount   = capital * riskPerTrade;
  const riskPerShare = Math.abs(entry - stopLoss);
  if (riskPerShare === 0) return 0;
  return Math.floor(riskAmount / riskPerShare);
}

// ─── Risk-reward ratio ────────────────────────────────────────────

function calculateRR({ entry, stopLoss, target }) {
  const risk   = Math.abs(entry - stopLoss);
  const reward = Math.abs(target - entry);
  if (risk === 0) return 0;
  return r2(reward / risk);
}

// ─── Trade validation ─────────────────────────────────────────────
// Only BUY-side signals qualify. STRONG_BUY additionally requires volume confirmation.

const ALLOWED_SIGNALS = new Set(['STRONG_BUY', 'BUY']);

function isValidTrade({ signal, rr, volumeSpike }) {
  if (!ALLOWED_SIGNALS.has(signal))            return false;
  if (rr < RISK_CONFIG.minRR)                  return false;
  if (signal === 'STRONG_BUY' && !volumeSpike) return false;
  return true;
}

// ─── Portfolio capacity ───────────────────────────────────────────

function canTakeTrade(portfolio, config) {
  const pf  = portfolio ?? global.portfolio;
  const cfg = config    ?? RISK_CONFIG;
  if (pf.openPositions.length >= cfg.maxPositions)              return false;
  if (pf.usedCapital          >= cfg.totalCapital * cfg.maxExposure) return false;
  return true;
}

// ─── Trade builder ────────────────────────────────────────────────
// On EXECUTE: records position + persists to tradeStore atomically.

function buildTrade({ symbol, price, stopLoss, target, signal, volumeSpike }) {
  const SKIP = (rr = 0) => ({
    symbol,
    entry:       r2(price    ?? 0),
    stopLoss:    r2(stopLoss ?? 0),
    target:      r2(target   ?? 0),
    quantity:    0,
    rr,
    capitalUsed: 0,
    decision:    'SKIP',
  });

  // Guard: indicators not yet warmed up
  if (!price || !stopLoss || !target) return SKIP();

  // Guard: symbol already has an open position — don't double-enter
  if (global.portfolio.openPositions.some((p) => p.symbol === symbol)) return SKIP(0);

  const entry = price;
  const rr    = calculateRR({ entry, stopLoss, target });

  if (!isValidTrade({ signal, rr, volumeSpike })) return SKIP(rr);
  if (!canTakeTrade())                             return SKIP(rr);

  const quantity = calculatePositionSize({
    capital:      RISK_CONFIG.totalCapital,
    riskPerTrade: RISK_CONFIG.riskPerTrade,
    entry,
    stopLoss,
  });

  if (quantity === 0) return SKIP(rr);

  const capitalUsed = r2(quantity * entry);

  // Final exposure guard
  const wouldExceed =
    global.portfolio.usedCapital + capitalUsed >
    RISK_CONFIG.totalCapital * RISK_CONFIG.maxExposure;
  if (wouldExceed) return SKIP(rr);

  const result = {
    symbol,
    entry:       r2(entry),
    stopLoss:    r2(stopLoss),
    target:      r2(target),
    quantity,
    rr,
    capitalUsed,
    decision:    'EXECUTE',
  };

  // Record position and persist trade log
  addPosition(result);
  tradeStore.addTrade(result);

  return result;
}

// ─── Position management ──────────────────────────────────────────
// Call these when an order is actually placed / closed in your broker layer.

function addPosition(trade) {
  global.portfolio.openPositions.push({
    symbol:      trade.symbol,
    entry:       trade.entry,
    stopLoss:    trade.stopLoss,
    target:      trade.target,
    quantity:    trade.quantity,
    capitalUsed: trade.capitalUsed,
  });
  global.portfolio.usedCapital = r2(global.portfolio.usedCapital + trade.capitalUsed);
}

function removePosition(symbol) {
  const idx = global.portfolio.openPositions.findIndex((p) => p.symbol === symbol);
  if (idx === -1) return;
  const [pos] = global.portfolio.openPositions.splice(idx, 1);
  global.portfolio.usedCapital = r2(Math.max(0, global.portfolio.usedCapital - pos.capitalUsed));
}

function getPortfolioSnapshot() {
  return {
    openPositions:  global.portfolio.openPositions.length,
    usedCapital:    global.portfolio.usedCapital,
    maxExposure:    r2(RISK_CONFIG.totalCapital * RISK_CONFIG.maxExposure),
    totalCapital:   RISK_CONFIG.totalCapital,
    capacityLeft:   r2(
      RISK_CONFIG.totalCapital * RISK_CONFIG.maxExposure - global.portfolio.usedCapital
    ),
  };
}

module.exports = {
  RISK_CONFIG,
  calculatePositionSize,
  calculateRR,
  isValidTrade,
  canTakeTrade,
  buildTrade,
  addPosition,
  removePosition,
  getPortfolioSnapshot,
};
