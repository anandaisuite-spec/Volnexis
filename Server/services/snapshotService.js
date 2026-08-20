'use strict';

/**
 * snapshotService.js
 * ─────────────────────────────────────────────────────────────────
 * Reads from the live global caches (set by upstoxFeed / marketDataService)
 * and persists a single market-close snapshot to MongoDB.
 * Only one document is kept — every save upserts the same singleton.
 */

const MarketSnapshot = require('../src/db/modules/marketSnapshot.module');
const marketHours    = require('./marketHours');
const logger         = require('../src/config/logger');

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

// A snapshot taken after the market has closed must reflect settlement,
// not a tick from before 15:30 IST. If every indexCache entry is older
// than today's 15:30 IST close, the caches are presumptively
// pre-settlement — refuse to persist a snapshot built from them rather
// than silently writing a doc whose capturedAt says "after close" but
// whose prices don't (the exact 16:09-write/15:28-content bug this guards).
function _isCacheStaleForCloseSnapshot(indexCache) {
  if (marketHours.isMarketOpen()) return false; // only relevant post-close
  const entries = Object.values(indexCache ?? {});
  if (entries.length === 0) return true; // nothing to check → treat as stale

  const ist = new Date(Date.now() + IST_OFFSET_MS);
  // "Today 15:30 IST" expressed as a true UTC epoch.
  const closeEpoch = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 10, 0, 0, 0) - IST_OFFSET_MS;

  const newestTick = Math.max(...entries.map((e) => e.timestamp ?? 0));
  return newestTick < closeEpoch;
}

async function safeCall(fn, fallback, label) {
  try {
    return await fn();
  } catch (err) {
    logger.error(`[${label}] Error: ${err.message}`);
    return fallback;
  }
}

function _buildPayload() {
  const indexCache = global.indexCache  ?? {};
  const fxCache    = global._fxCache    ?? null;

  const indices = {};
  const sectors = {};

  for (const [, entry] of Object.entries(indexCache)) {
    if (!entry) continue;
    const key = entry.label ?? entry.ticker;
    if (!key) continue;

    if (entry.indexType === 'index' || entry.indexType === 'sector') {
      indices[key] = { ltp: entry.ltp, change: entry.change, changePct: entry.changePct };
    }
    if (entry.indexType === 'sector') {
      sectors[key] = { ltp: entry.ltp, changePct: entry.changePct };
    }
  }

  // Prefer equity poller cache (has real close prices from REST API).
  // Fall back to WebSocket marketCache when poller hasn't run yet.
  let gainers = global._gainers ?? [];
  let losers  = global._losers  ?? [];

  if (gainers.length === 0 && losers.length === 0) {
    const movers  = [];
    const mktCache = global.marketCache ?? {};
    const seen    = new Set();
    for (const [key, tick] of Object.entries(mktCache)) {
      if (!tick?.ltp) continue;
      if (key.includes('|')) continue;
      const symbol = tick.ticker ?? key;
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      const prevClose   = tick.prevClose ?? 0;
      const hasRealPrev = prevClose > 0 && prevClose !== tick.ltp;
      if (!hasRealPrev) continue;
      const changePct = Math.round(((tick.ltp - prevClose) / prevClose) * 10000) / 100;
      movers.push({ symbol, ltp: tick.ltp, changePct });
    }
    movers.sort((a, b) => b.changePct - a.changePct);
    gainers = movers.filter((m) => m.changePct > 0).slice(0, 10);
    losers  = movers.filter((m) => m.changePct < 0).slice(-10).reverse();
  }

  // Equities map — same shape as the /live route builds from the poller cache.
  const equities = {};
  for (const [symbol, eq] of Object.entries(global.equityQuoteCache ?? {})) {
    equities[symbol] = {
      ltp:       eq.ltp,
      change:    eq.change,
      changePct: eq.changePct,
      open:      eq.open,
      high:      eq.high,
      low:       eq.low,
      prevClose: eq.prevClose,
      volume:    eq.volume,
    };
  }

  return {
    indices,
    sectors,
    equities,
    gainers,
    losers,
    fx:         fxCache ? { 'USD/INR': { value: fxCache.value } } : {},
    capturedAt: new Date(),
    isLive:     false,
  };
}

/**
 * Captures the current state of all global caches and upserts a single
 * MarketSnapshot document (singleton pattern — keyed by { key: 'singleton' }).
 *
 * Refuses to write when the market is closed and every cached tick still
 * predates today's 15:30 IST close — that would persist a pre-settlement
 * price under a post-close capturedAt, which is exactly what made the
 * snapshot untrustworthy before. Callers should treat a null return as
 * "nothing worth saving right now", not an error.
 *
 * @param {object} [opts]
 * @param {string} [opts.logLevel='info'] 'debug' for rolling snapshots to avoid log spam
 * @param {boolean} [opts.force=false] bypass the staleness guard (manual trigger route)
 * @returns {Promise<object|null>} the saved payload, or null if refused as stale
 */
async function takeSnapshot(opts = {}) {
  if (!opts.force && _isCacheStaleForCloseSnapshot(global.indexCache)) {
    logger.warn('Snapshot skipped — in-memory cache is pre-settlement (stale for a post-close snapshot)');
    return null;
  }

  const payload = _buildPayload();
  const result = await safeCall(
    () => MarketSnapshot.findOneAndUpdate(
      { key: 'singleton' },
      { $set: { ...payload, key: 'singleton' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ),
    null,
    'SnapshotService.takeSnapshot',
  );
  if (!result) throw new Error('MongoDB upsert returned null — check connection');
  const ist  = new Date(payload.capturedAt.getTime() + IST_OFFSET_MS);
  const hhmm = `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
  const log  = opts.logLevel === 'debug' ? logger.debug.bind(logger) : logger.info.bind(logger);
  log('Market snapshot saved', { capturedAt: hhmm, symbols: Object.keys(payload.indices).length });
  return payload;
}

/**
 * Retrieves the latest saved snapshot from MongoDB.
 * Returns null if none exists yet.
 */
async function getSnapshot() {
  return safeCall(
    () => MarketSnapshot.findOne({ key: 'singleton' }).lean(),
    null,
    'SnapshotService.getSnapshot',
  );
}

module.exports = { takeSnapshot, getSnapshot };
