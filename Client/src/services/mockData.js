export const mockStocks = [
  { ticker: 'RELIANCE', company: 'Reliance Industries', price: 2945.60, change: 1.38, volume: 4520000, rsi: 63.5, trend: 'uptrend', signal: 'BUY', high: 2978.00, low: 2914.30, open: 2928.88, close: 2945.60 },
  { ticker: 'TCS', company: 'Tata Consultancy Services', price: 3661.37, change: -1.35, volume: 1230000, rsi: 48.2, trend: 'downtrend', signal: 'SELL', high: 3720.00, low: 3640.00, open: 3700.00, close: 3661.37 },
  { ticker: 'INFY', company: 'Infosys Limited', price: 1692.66, change: 0.67, volume: 2890000, rsi: 55.8, trend: 'sideways', signal: 'HOLD', high: 1710.00, low: 1680.00, open: 1685.00, close: 1692.66 },
  { ticker: 'HDFCBANK', company: 'HDFC Bank', price: 1661.65, change: 0.89, volume: 3450000, rsi: 58.3, trend: 'uptrend', signal: 'BUY', high: 1675.00, low: 1650.00, open: 1655.00, close: 1661.65 },
  { ticker: 'ICICIBANK', company: 'ICICI Bank', price: 1245.30, change: 2.15, volume: 5120000, rsi: 67.2, trend: 'uptrend', signal: 'STRONG_BUY', high: 1260.00, low: 1230.00, open: 1232.00, close: 1245.30 },
  { ticker: 'SBIN', company: 'State Bank of India', price: 812.45, change: -0.54, volume: 6780000, rsi: 44.1, trend: 'sideways', signal: 'WAIT', high: 825.00, low: 808.00, open: 817.00, close: 812.45 },
  { ticker: 'TATAMOTORS', company: 'Tata Motors', price: 850.25, change: 2.15, volume: 8920000, rsi: 71.4, trend: 'uptrend', signal: 'BUY', high: 865.00, low: 838.00, open: 840.00, close: 850.25 },
  { ticker: 'WIPRO', company: 'Wipro Limited', price: 478.90, change: -1.12, volume: 2340000, rsi: 39.8, trend: 'downtrend', signal: 'SELL', high: 490.00, low: 475.00, open: 484.00, close: 478.90 },
];

export const mockAnalysis = {
  ticker: 'RELIANCE', exchange: 'NSE', company: 'Reliance Industries',
  open: 2928.88, high: 2978.00, low: 2914.30, close: 2945.60,
  rsi: 63.5, macdSignal: 'POSITIVE CROSSOVER', maSignal: 'GOLDEN CROSS',
  summary: 'RELIANCE holding bullish structure with strong institutional support.',
  marketCap: 1998.50, peRatio: 28.40, dayRange: [2914.30, 2978.00], atr: 41.24,
};

export const mockDecision = {
  ticker: 'RELIANCE', action: 'BUY', confidence: 72, riskLabel: 'Medium Risk',
  entryTarget: 2945.60, stopLoss: 2895.00, takeProfit: 3050.00, riskReward: '1:2.1',
  reasoning: 'Strong bullish momentum with institutional buying. MACD positive crossover confirmed.',
};

export const mockTrades = [
  { id: 't1', symbol: 'RELIANCE', entry: 2880.00, exitPrice: 2945.60, quantity: 10, pnl: 656.00, status: 'WIN', openedAt: new Date(Date.now() - 86400000).toISOString() },
  { id: 't2', symbol: 'TCS', entry: 3720.00, exitPrice: 3661.37, quantity: 5, pnl: -293.15, status: 'LOSS', openedAt: new Date(Date.now() - 172800000).toISOString() },
  { id: 't3', symbol: 'ICICIBANK', entry: 1232.00, exitPrice: null, quantity: 20, pnl: null, status: 'OPEN', openedAt: new Date(Date.now() - 3600000).toISOString() },
];

export const mockPerf = {
  totalTrades: 12, winTrades: 8, lossTrades: 3, openTrades: 1,
  winRate: 72, totalPnL: 4850.25, avgRR: 2.1, maxDrawdown: 1200.00,
};

export const mockCandles = (() => {
  const now = Math.floor(Date.now() / 1000);
  const step = 5 * 60;
  let price = 2900;
  return Array.from({ length: 30 }, (_, i) => {
    const open = price;
    const change = (Math.random() - 0.45) * 20;
    const close = Math.max(open + change, 1);
    const high = Math.max(open, close) + Math.random() * 10;
    const low = Math.min(open, close) - Math.random() * 10;
    price = close;
    return { time: now - (30 - i) * step, open: +open.toFixed(2), high: +high.toFixed(2), low: +low.toFixed(2), close: +close.toFixed(2) };
  });
})();
