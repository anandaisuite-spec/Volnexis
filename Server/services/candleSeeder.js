'use strict';

/**
 * candleSeeder.js  (Upstox)
 * ─────────────────────────────────────────────────────────────────
 * Fetches ~100 days of daily historical candles from Upstox's
 * historical-candle API for each watchlist symbol, then seeds
 * marketDataService._history so indicators can compute immediately
 * without waiting hours for live ticks to accumulate.
 *
 * Instrument keys come from upstoxInstruments (single source of truth).
 *
 * Endpoint:
 *   GET https://api.upstox.com/v2/historical-candle/
 *       {instrument_key}/{unit}/{to_date}/{from_date}
 *   → { data: { candles: [[ts, open, high, low, close, volume, oi]] } }
 * ─────────────────────────────────────────────────────────────────
 */

const axios      = require('axios');
const marketData = require('./marketDataService');
const tokenMgr   = require('./upstoxTokenManager');
const { getInstrumentByTicker } = require('./upstoxInstruments');

const BASE_URL = 'https://api.upstox.com/v2/historical-candle';
const UNIT     = 'day';
const DAYS     = 100;
const DELAY_MS = 250;   // gap between requests — gentle rate-limit guard

function _sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function _ymd(date) { return date.toISOString().split('T')[0]; }

async function _fetchCandles(instrumentKey) {
  const token    = tokenMgr.getToken();
  const toDate   = _ymd(new Date());
  const fromDate = _ymd(new Date(Date.now() - DAYS * 86_400_000));

  const url =
    `${BASE_URL}/${encodeURIComponent(instrumentKey)}/${UNIT}/${toDate}/${fromDate}`;

  try {
    const resp = await axios.get(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      timeout: 15_000,
    });

    const rows = resp.data?.data?.candles;
    if (!Array.isArray(rows) || rows.length === 0) {
      console.warn(`[CandleSeeder] No data for ${instrumentKey}`);
      return [];
    }

    // Upstox returns newest-first; normalise to oldest-first like the old seeder.
    return rows
      .map(([ts, open, high, low, close, volume]) => ({
        time:   new Date(ts).getTime(),
        open:   Number(open),
        high:   Number(high),
        low:    Number(low),
        close:  Number(close),
        volume: Number(volume) || 0,
      }))
      .sort((a, b) => a.time - b.time);
  } catch (err) {
    const msg = err.response?.data?.errors?.[0]?.message ?? err.message;
    console.warn(`[CandleSeeder] Fetch failed for ${instrumentKey}: ${msg}`);
    return [];
  }
}

/**
 * Seeds historical candle data for the given symbols.
 * Skips any symbol whose instrument key cannot be resolved.
 *
 * @param {string[]} symbols  Ticker list e.g. ['RELIANCE', 'TCS', ...]
 */
async function seedAll(symbols) {
  if (!tokenMgr.getToken()) {
    console.warn('[CandleSeeder] No valid Upstox token — skipping historical seed');
    return;
  }

  console.log(`[CandleSeeder] Seeding candle history for ${symbols.length} symbols…`);

  for (const symbol of symbols) {
    const inst = getInstrumentByTicker(symbol);
    if (!inst) {
      console.warn(`[CandleSeeder] No instrument found for ${symbol} — skipping`);
      continue;
    }

    const candles = await _fetchCandles(inst.key);
    if (candles.length > 0) {
      marketData.seedCandleHistory(symbol, candles);
      console.log(`[CandleSeeder] ${symbol} seeded with ${candles.length} candles`);
    }

    await _sleep(DELAY_MS);
  }

  console.log('[CandleSeeder] Historical seed complete.');
}

module.exports = { seedAll };
