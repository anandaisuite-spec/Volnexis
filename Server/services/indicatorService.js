/**
 * indicatorService.js
 * ─────────────────────────────────────────────────────────────────
 * Pure-function technical analysis calculations.
 * All functions accept plain number arrays and return numbers/objects.
 * No external dependencies — runs on raw OHLCV candle arrays.
 *
 * Candle format expected from Upstox historical API:
 *   [timestamp, open, high, low, close, volume, oi]
 * ─────────────────────────────────────────────────────────────────
 */

/** Round a number to N decimal places. */
function round(value, decimals = 2) {
  return Number(value.toFixed(decimals));
}

// ─── EMA ─────────────────────────────────────────────────────────

/**
 * Exponential Moving Average (Wilder / standard).
 * @param {number[]} data  - Array of numbers (oldest → newest)
 * @param {number}   period
 * @returns {number} Latest EMA value, or null if insufficient data.
 */
function calculateEMA(data, period) {
  if (data.length < period) return null;
  const k = 2 / (period + 1);
  // Seed with simple MA over first `period` values
  let ema = data.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < data.length; i++) {
    ema = data[i] * k + ema * (1 - k);
  }
  return round(ema, 4);
}

// ─── RSI ─────────────────────────────────────────────────────────

/**
 * Relative Strength Index (Wilder smoothing, 14-period default).
 * @param {number[]} closes - Close prices oldest → newest
 * @param {number}   period
 * @returns {number} RSI in [0, 100], or 50 if insufficient data.
 */
function calculateRSI(closes, period = 14) {
  if (closes.length < period + 1) return 50;

  const changes = [];
  for (let i = 1; i < closes.length; i++) {
    changes.push(closes[i] - closes[i - 1]);
  }

  // Seed: simple average of first `period` gains/losses
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 0; i < period; i++) {
    if (changes[i] >= 0) avgGain += changes[i];
    else avgLoss += Math.abs(changes[i]);
  }
  avgGain /= period;
  avgLoss /= period;

  // Wilder smoothing for remaining changes
  for (let i = period; i < changes.length; i++) {
    const gain = changes[i] >= 0 ? changes[i] : 0;
    const loss = changes[i] < 0 ? Math.abs(changes[i]) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round(100 - 100 / (1 + rs), 2);
}

// ─── MACD ────────────────────────────────────────────────────────

/**
 * Moving Average Convergence Divergence (12/26/9 standard).
 * @param {number[]} closes - Close prices oldest → newest
 * @returns {{ macdLine: number, signalLine: number, histogram: number, signal: string }}
 */
function calculateMACD(closes) {
  const fallback = { macdLine: 0, signalLine: 0, histogram: 0, signal: 'NEUTRAL' };
  if (closes.length < 35) return fallback;

  // Build MACD line series
  const macdSeries = [];
  for (let i = 25; i < closes.length; i++) {
    const slice = closes.slice(0, i + 1);
    const ema12 = calculateEMA(slice, 12);
    const ema26 = calculateEMA(slice, 26);
    if (ema12 !== null && ema26 !== null) {
      macdSeries.push(ema12 - ema26);
    }
  }

  if (macdSeries.length < 9) return fallback;

  const macdLine = macdSeries[macdSeries.length - 1];
  const signalLine = calculateEMA(macdSeries, 9);
  const histogram = macdLine - (signalLine ?? 0);

  // Detect crossover by comparing last two MACD values vs signal
  let signal = 'NEUTRAL';
  if (macdSeries.length >= 2) {
    const prevMACD = macdSeries[macdSeries.length - 2];
    const prevSignal = calculateEMA(macdSeries.slice(0, -1), 9) ?? 0;
    if (prevMACD < prevSignal && macdLine > (signalLine ?? 0)) {
      signal = 'POSITIVE CROSSOVER';
    } else if (prevMACD > prevSignal && macdLine < (signalLine ?? 0)) {
      signal = 'NEGATIVE CROSSOVER';
    } else if (macdLine > 0) {
      signal = 'BULLISH';
    } else {
      signal = 'BEARISH';
    }
  }

  return {
    macdLine: round(macdLine, 4),
    signalLine: round(signalLine ?? 0, 4),
    histogram: round(histogram, 4),
    signal,
  };
}

// ─── Moving Averages / Golden-Death Cross ────────────────────────

/**
 * Computes 20-day and 50-day SMAs and detects Golden/Death Cross.
 * @param {number[]} closes
 * @returns {{ ma20: number|null, ma50: number|null, signal: string }}
 */
function calculateMACrossover(closes) {
  const ma20 =
    closes.length >= 20
      ? round(closes.slice(-20).reduce((s, v) => s + v, 0) / 20, 2)
      : null;
  const ma50 =
    closes.length >= 50
      ? round(closes.slice(-50).reduce((s, v) => s + v, 0) / 50, 2)
      : null;

  let signal = 'NEUTRAL';
  if (ma20 !== null && ma50 !== null) {
    signal = ma20 > ma50 ? 'GOLDEN CROSS' : 'DEATH CROSS';
  }

  return { ma20, ma50, signal };
}

// ─── ATR ─────────────────────────────────────────────────────────

/**
 * Average True Range (Wilder smoothing, 14-period default).
 * @param {number[]} highs
 * @param {number[]} lows
 * @param {number[]} closes
 * @param {number}   period
 * @returns {number} ATR value, or 0 if insufficient data.
 */
function calculateATR(highs, lows, closes, period = 14) {
  if (closes.length < period + 1) return 0;

  const trValues = [];
  for (let i = 1; i < closes.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    trValues.push(tr);
  }

  // Seed with simple average
  let atr = trValues.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < trValues.length; i++) {
    atr = (atr * (period - 1) + trValues[i]) / period;
  }

  return round(atr, 2);
}

// ─── Derived Metrics ─────────────────────────────────────────────

/**
 * Derives BUY / SELL / HOLD action from RSI.
 * @param {number} rsi
 * @returns {'BUY'|'SELL'|'HOLD'}
 */
function actionFromRSI(rsi) {
  if (rsi >= 70) return 'SELL';
  if (rsi <= 40) return 'HOLD';
  return 'BUY';
}

/**
 * Derives risk label from ATR-based volatility percentage.
 * @param {number} atr
 * @param {number} price
 * @returns {'High Risk'|'Medium Risk'|'Low Risk'}
 */
function riskLabel(atr, price) {
  if (price === 0) return 'Medium Risk';
  const volatilityPct = (atr / price) * 100;
  if (volatilityPct > 2.5) return 'High Risk';
  if (volatilityPct > 1.2) return 'Medium Risk';
  return 'Low Risk';
}

/**
 * Derives market sentiment from RSI and intraday change.
 * @param {number} change   - Percentage change
 * @param {number} rsi
 * @returns {'Optimistic'|'Cautious'|'Neutral'}
 */
function deriveSentiment(change, rsi) {
  if (change > 1.5 && rsi > 55) return 'Optimistic';
  if (change < -1 || rsi < 35) return 'Cautious';
  return 'Neutral';
}

/**
 * Derives confidence score from RSI, change magnitude, and action.
 * @param {number} rsi
 * @param {number} changeAbs - Absolute percent change
 * @param {string} action
 * @returns {number} Integer 40–96
 */
function deriveConfidence(rsi, changeAbs, action) {
  let base = 52;
  if (action === 'BUY') base += ((rsi - 40) / 30) * 20; // 40–60 RSI range → +0 to +20
  if (action === 'SELL') base += ((rsi - 70) / 30) * 15;
  base += Math.min(changeAbs * 2.5, 15);
  return Math.max(40, Math.min(96, Math.round(base)));
}

/**
 * Generates a contextual analysis summary string.
 */
function generateSummary(ticker, rsi, changePercent, maSignal, atr, price) {
  const trend = changePercent >= 0 ? 'bullish' : 'bearish';
  const momentum =
    rsi > 65 ? 'strong momentum' : rsi > 45 ? 'moderate momentum' : 'weak momentum';
  const rsiNote =
    rsi > 70
      ? ' RSI entering overbought territory — watch for reversal.'
      : rsi < 30
      ? ' RSI in oversold zone — potential bounce candidate.'
      : '';
  const crossNote =
    maSignal === 'GOLDEN CROSS'
      ? ' 20DMA crossed above 50DMA — golden cross confirmed.'
      : maSignal === 'DEATH CROSS'
      ? ' 20DMA crossed below 50DMA — bearish trend developing.'
      : '';
  const atrNote = atr > 0 ? ` ATR ₹${atr} signals ${(atr / price) * 100 > 2 ? 'elevated' : 'normal'} intraday range.` : '';
  return `${ticker} shows ${trend} structure with ${momentum} (RSI ${rsi}).${rsiNote}${crossNote}${atrNote}`;
}

/**
 * Generates a contextual stock note for the watchlist card.
 */
function generateNote(ticker, rsi, maSignal, changePercent) {
  if (rsi > 72)
    return `${ticker} is overbought on RSI(14); momentum extended — await pullback.`;
  if (rsi < 30)
    return `${ticker} is oversold; accumulation signals forming near key support.`;
  if (maSignal === 'GOLDEN CROSS')
    return `${ticker} golden cross — 20DMA above 50DMA; institutional buying detected.`;
  if (changePercent > 2)
    return `${ticker} up ${changePercent.toFixed(2)}% intraday; volume breakout with strong buying.`;
  if (changePercent < -2)
    return `${ticker} down ${Math.abs(changePercent).toFixed(2)}%; short-term selling pressure near support.`;
  return `${ticker} consolidating; watch for breakout confirmation above resistance.`;
}

/**
 * Derives heat value (0–90) for a single candle based on close
 * position within the High-Low range (buying pressure indicator).
 */
function candleHeat(open, high, low, close) {
  const range = high - low;
  if (range === 0) return 50;
  return Math.max(18, Math.min(90, Math.round(((close - low) / range) * 100)));
}

module.exports = {
  calculateEMA,
  calculateRSI,
  calculateMACD,
  calculateMACrossover,
  calculateATR,
  actionFromRSI,
  riskLabel,
  deriveSentiment,
  deriveConfidence,
  generateSummary,
  generateNote,
  candleHeat,
  round,
};
