'use strict';

const fs   = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../data/trades.json');

function _load() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return { open: [], closed: [] }; }
}

function _save(store) {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2)); }
  catch (e) { console.error('[TradeStore] Write error:', e.message); }
}

let _store = null;
function _get() {
  if (!_store) _store = _load();
  return _store;
}

function addTrade(trade) {
  const store = _get();
  // Deduplicate: skip if symbol already has an open position
  if (store.open.some((t) => t.symbol === trade.symbol)) return null;
  const entry = {
    id:          `${trade.symbol}_${Date.now()}`,
    symbol:      trade.symbol,
    entry:       trade.entry,
    stopLoss:    trade.stopLoss,
    target:      trade.target,
    quantity:    trade.quantity,
    capitalUsed: trade.capitalUsed,
    rr:          trade.rr,
    openedAt:    new Date().toISOString(),
    status:      'OPEN',
  };
  store.open.push(entry);
  _save(store);
  return entry;
}

function closeTrade(symbol, exitPrice) {
  const store = _get();
  const idx = store.open.findIndex((t) => t.symbol === symbol);
  if (idx === -1) return null;
  const [trade] = store.open.splice(idx, 1);
  const pnl = Math.round((exitPrice - trade.entry) * trade.quantity * 100) / 100;
  const closed = {
    ...trade,
    exitPrice,
    pnl,
    closedAt: new Date().toISOString(),
    status:   pnl >= 0 ? 'WIN' : 'LOSS',
  };
  store.closed.push(closed);
  _save(store);
  return closed;
}

function getOpenTrades()   { return [..._get().open];   }
function getClosedTrades() { return [..._get().closed]; }
function getAllTrades()     { const s = _get(); return [...s.open, ...s.closed]; }

function getPerformanceMetrics() {
  const { open, closed } = _get();
  const total  = closed.length;
  const wins   = closed.filter((t) => t.status === 'WIN').length;
  const losses = closed.filter((t) => t.status === 'LOSS').length;
  const totalPnL = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);

  // Running peak-to-trough max drawdown
  let peak = 0, trough = 0, runningPnL = 0, maxDrawdown = 0;
  for (const t of closed) {
    runningPnL += t.pnl ?? 0;
    if (runningPnL > peak) { peak = runningPnL; trough = runningPnL; }
    if (runningPnL < trough) {
      trough = runningPnL;
      const dd = peak - trough;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }
  }

  const avgRR = closed.length
    ? Math.round(closed.reduce((s, t) => s + (t.rr ?? 0), 0) / closed.length * 100) / 100
    : 0;

  return {
    totalTrades: total,
    winTrades:   wins,
    lossTrades:  losses,
    openTrades:  open.length,
    winRate:     total ? Math.round((wins / total) * 1000) / 10 : 0,
    totalPnL:    Math.round(totalPnL * 100) / 100,
    avgRR,
    maxDrawdown: Math.round(maxDrawdown * 100) / 100,
  };
}

module.exports = {
  addTrade,
  closeTrade,
  getOpenTrades,
  getClosedTrades,
  getAllTrades,
  getPerformanceMetrics,
};
