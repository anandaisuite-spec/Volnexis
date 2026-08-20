'use strict';

/**
 * sectorBreadth.js
 * ─────────────────────────────────────────────────────────────────
 * Single source of truth for per-sector breadth: groups the tracked
 * universe by sector, counts advancers/decliners from the live equity
 * quote cache, and pairs each sector with the REAL sector-index
 * changePct from indexCache (never derived from constituents).
 *
 * Used by both GET /api/market/sector-breadth and the WS
 * SECTOR_BREADTH_UPDATE broadcast — one computation, two transports.
 * Short internal cache absorbs per-tick call bursts.
 * ─────────────────────────────────────────────────────────────────
 */

const instr       = require('./upstoxInstruments');
const marketHours = require('./marketHours');

// Sector bucket → canonical index label (mirrors the dashboard SECTOR_MAP).
const SECTOR_INDEX_LABEL = {
  BANKING:       'NIFTY BANK',
  AUTO:          'NIFTY AUTO',
  IT:            'NIFTY IT',
  FMCG:          'NIFTY FMCG',
  PHARMA:        'NIFTY PHARMA',
  REALTY:        'NIFTY REALTY',
  METAL:         'NIFTY METAL',
  ENERGY:        'NIFTY ENERGY',
  MEDIA:         'NIFTY MEDIA',
  'PSU BANK':    'NIFTY PSU BANK',
  'FIN SERVICE': 'NIFTY FIN SERVICE',
};

const CACHE_TTL_MS = 4_000;   // absorbs per-tick bursts; well under the 5s poll cadence

let _cache   = null;
let _cacheAt = 0;

function computeSectorBreadth() {
  if (_cache && Date.now() - _cacheAt < CACHE_TTL_MS) return _cache;

  const bySector = instr.getEquitiesBySector();
  const eqCache  = global.equityQuoteCache ?? {};
  const idxCache = global.indexCache ?? {};

  const sectors = Object.entries(bySector).map(([name, tickers]) => {
    let advancers = 0, decliners = 0, unchanged = 0;
    for (const t of tickers) {
      const pct = eqCache[t]?.changePct;
      if (pct > 0)      advancers++;
      else if (pct < 0) decliners++;
      else              unchanged++;   // 0 or missing
    }
    const denom      = advancers + decliners;
    const breadthPct = denom > 0 ? Math.round((advancers / denom) * 1000) / 10 : null;
    const idxEntry   = idxCache[SECTOR_INDEX_LABEL[name]] ?? null;

    return {
      name,
      advancers,
      decliners,
      unchanged,
      breadthPct,
      changePct:    idxEntry?.changePct ?? null,
      trackedCount: tickers.length,
    };
  }).sort((a, b) => (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity));

  _cache = {
    sectors,
    totalAdvancingSectors: sectors.filter((s) => s.changePct != null && s.changePct > 0).length,
    totalDecliningSectors: sectors.filter((s) => s.changePct != null && s.changePct < 0).length,
    generatedAt: new Date().toISOString(),
    isLive:      marketHours.isMarketOpen(),
  };
  _cacheAt = Date.now();
  return _cache;
}

module.exports = { computeSectorBreadth };
