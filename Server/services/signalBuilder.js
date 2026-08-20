'use strict';

/**
 * signalBuilder.js
 * ─────────────────────────────────────────────────────────────────
 * Builds structured AI prompts from computed indicator payloads.
 * Pure function — no HTTP calls, no state, no side effects.
 *
 * Public API:
 *   buildPrompt(symbol, indicators)  → string (prompt for AI)
 * ─────────────────────────────────────────────────────────────────
 */

/**
 * Derives a plain-English bias label from indicators.
 * Used inside the prompt to anchor the AI's directional framing.
 *
 * @param {object} indicators
 * @returns {'bullish'|'bearish'|'neutral'}
 */
function _bias(indicators) {
  const { rsi14, macd, trend } = indicators;
  let score = 0;

  // Trend from EMA crossover
  if (trend === 'bullish') score += 2;
  if (trend === 'bearish') score -= 2;

  // MACD histogram direction
  if (macd.histogram > 0) score += 1;
  if (macd.histogram < 0) score -= 1;

  // RSI zone
  if (rsi14 > 55) score += 1;
  if (rsi14 < 45) score -= 1;

  if (score >= 2)  return 'bullish';
  if (score <= -2) return 'bearish';
  return 'neutral';
}

/**
 * buildPrompt
 *
 * Produces a prompt under ~400 tokens that instructs the AI to:
 *  • Act as a trading assistant
 *  • Explain indicators in plain English
 *  • Suggest a directional bias
 *  • Recommend key levels to watch
 *  • Explicitly disclaim price prediction and financial advice
 *
 * @param {string} symbol
 * @param {{
 *   rsi14:         number,
 *   macd:          { line: number, signal: number, histogram: number },
 *   ema20:         number|null,
 *   ema50:         number|null,
 *   atr14:         number,
 *   volumeAvg20:   number,
 *   currentVolume: number,
 *   trend:         string,
 * }} indicators
 * @returns {string}
 */
function buildPrompt(symbol, indicators) {
  const {
    rsi14, macd, ema20, ema50, atr14,
    volumeAvg20, currentVolume, trend,
  } = indicators;

  const bias        = _bias(indicators);
  const volRatio    = volumeAvg20 > 0
    ? (currentVolume / volumeAvg20).toFixed(2)
    : 'N/A';
  const ema20str    = ema20  !== null ? ema20  : 'N/A';
  const ema50str    = ema50  !== null ? ema50  : 'N/A';
  const macdSignStr = macd.histogram > 0 ? 'positive (bullish pressure)' : 'negative (bearish pressure)';

  return `You are a trading assistant providing educational analysis for NSE/BSE stocks.

SYMBOL: ${symbol}
INDICATOR SNAPSHOT:
- RSI(14): ${rsi14} ${rsi14 > 70 ? '[OVERBOUGHT]' : rsi14 < 30 ? '[OVERSOLD]' : '[NEUTRAL ZONE]'}
- MACD Line: ${macd.line} | Signal: ${macd.signal} | Histogram: ${macd.histogram} (${macdSignStr})
- EMA20: ${ema20str} | EMA50: ${ema50str} | Trend: ${trend.toUpperCase()}
- ATR(14): ${atr14} (volatility / avg daily range)
- Volume: ${currentVolume} vs 20-period avg ${volumeAvg20} (ratio: ${volRatio}x)
- Overall Bias: ${bias.toUpperCase()}

TASK:
1. In 3-4 sentences, explain what these indicators are signaling in plain English — as if talking to a beginner trader.
2. State the directional bias (bullish / bearish / neutral) and briefly explain why.
3. Mention one or two KEY LEVELS to watch (e.g. EMA levels, overbought/oversold RSI thresholds).
4. Keep the entire response under 150 words.

IMPORTANT RULES:
- Do not predict exact prices.
- Do not give financial advice.
- This is for informational and educational purposes only.
- Do not mention specific buy/sell entry prices.
- End with: "Always use proper risk management."`;
}

module.exports = { buildPrompt };
