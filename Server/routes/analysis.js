'use strict';

/**
 * routes/analysis.js
 * ─────────────────────────────────────────────────────────────────
 * GET /api/analysis/:symbol
 *   Pull last 100 candles from the in-memory candle store,
 *   run the AI indicator-explanation pipeline, return JSON.
 *
 * Errors:
 *   400 — fewer than 20 candles available for the symbol
 *   500 — both AI providers failed
 * ─────────────────────────────────────────────────────────────────
 */

const express    = require('express');
const marketData = require('../services/marketDataService');
const { getAnalysis } = require('../services/aiAnalysisService');

const router = express.Router();

router.get('/analysis/:symbol', async (req, res, next) => {
  const symbol = String(req.params.symbol).toUpperCase();

  // Pull raw candle tuples [dateStr, O, H, L, C, V, 0] from in-memory store
  const raw = marketData.getCandleHistory(symbol);

  if (!Array.isArray(raw) || raw.length < 20) {
    return res.status(400).json({ error: 'Insufficient data for symbol' });
  }

  // Take last 100, convert tuples to OHLCV objects
  const candles = raw.slice(-100).map((c) => ({
    open:   c[1],
    high:   c[2],
    low:    c[3],
    close:  c[4],
    volume: c[5] ?? 0,
  }));

  try {
    const result = await getAnalysis(symbol, candles);
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
