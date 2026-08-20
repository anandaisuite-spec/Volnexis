'use strict';

/**
 * Where LTP sits within today's low–high range, as 0–100.
 * Returns null (never 0, never a guess) when high/low aren't available
 * yet or the range is degenerate — callers must render an honest "—".
 */
function dayRangePct(ltp, low, high) {
  if (ltp == null || low == null || high == null || high <= low) return null;
  const pct = ((ltp - low) / (high - low)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

module.exports = { dayRangePct };
