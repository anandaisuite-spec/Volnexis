'use strict';

/**
 * upstoxInstruments.js
 * ─────────────────────────────────────────────────────────────────
 * Single source of truth for Upstox instrument keys.
 *
 * Upstox identifies instruments by an exchange-prefixed key:
 *   - Equities: "NSE_EQ|<ISIN>"        e.g. "NSE_EQ|INE002A01018" (RELIANCE)
 *   - Indices:  "NSE_INDEX|<name>"     e.g. "NSE_INDEX|Nifty 50"
 *               "BSE_INDEX|SENSEX"
 *
 * The rest of the codebase still speaks in plain tickers ('RELIANCE')
 * and canonical index labels ('NIFTY 50'). This module maps between
 * those and Upstox instrument keys so the feed, poller, candle seeder,
 * and REST routes all agree.
 *
 * Universe: NIFTY 50 members plus enough real NSE sectoral-index
 * constituents that per-sector breadth (sectorBreadth.js → the Market
 * Pulse card) is computed from stocks that actually belong to the
 * index shown on the tile.
 *
 * Sector rules:
 *   • `sectors` lists ONLY real memberships of the tracked NSE
 *     sectoral indices (NIFTY BANK / PSU BANK / FIN SERVICE / IT /
 *     AUTO / FMCG / PHARMA / REALTY / METAL / ENERGY / MEDIA).
 *   • A stock in several indices lists all of them (e.g. SBIN is in
 *     NIFTY BANK, NIFTY PSU BANK and NIFTY FIN SERVICE).
 *   • Stocks in none of those indices carry sectors: [] — still
 *     polled (watchlist / movers) but never counted in any sector's
 *     breadth. Do NOT re-bucket them by "closest match"; that
 *     produced wrong breadth data (e.g. Bharti Airtel is telecom,
 *     not a NIFTY MEDIA constituent).
 *   • Every ticker↔ISIN pair was verified against the live Upstox
 *     quotes API (the response echoes the trading symbol) on
 *     2026-07-13. Verify the same way before adding more, or check
 *     the instrument master:
 *     https://assets.upstox.com/market-quote/instruments/exchange/complete.json.gz
 * ─────────────────────────────────────────────────────────────────
 */

const EQUITIES = [
  // ── NIFTY 50 core (original tracked universe) ────────────────────
  { ticker: 'RELIANCE',   isin: 'INE002A01018', sectors: ['ENERGY'] },
  { ticker: 'TCS',        isin: 'INE467B01029', sectors: ['IT'] },
  { ticker: 'HDFCBANK',   isin: 'INE040A01034', sectors: ['BANKING', 'FIN SERVICE'] },
  { ticker: 'INFY',       isin: 'INE009A01021', sectors: ['IT'] },
  { ticker: 'ICICIBANK',  isin: 'INE090A01021', sectors: ['BANKING', 'FIN SERVICE'] },
  { ticker: 'HINDUNILVR', isin: 'INE030A01027', sectors: ['FMCG'] },
  { ticker: 'SBIN',       isin: 'INE062A01020', sectors: ['PSU BANK', 'BANKING', 'FIN SERVICE'] },
  { ticker: 'BHARTIARTL', isin: 'INE397D01024', sectors: [] },   // telecom — in no tracked sectoral index
  { ticker: 'ITC',        isin: 'INE154A01025', sectors: ['FMCG'] },
  { ticker: 'KOTAKBANK',  isin: 'INE237A01036', sectors: ['BANKING', 'FIN SERVICE'] },
  { ticker: 'LT',         isin: 'INE018A01030', sectors: [] },   // infrastructure — not NIFTY REALTY
  { ticker: 'AXISBANK',   isin: 'INE238A01034', sectors: ['BANKING', 'FIN SERVICE'] },
  { ticker: 'BAJFINANCE', isin: 'INE296A01032', sectors: ['FIN SERVICE'] },
  { ticker: 'ASIANPAINT', isin: 'INE021A01026', sectors: [] },   // paints — not NIFTY FMCG
  { ticker: 'MARUTI',     isin: 'INE585B01010', sectors: ['AUTO'] },
  { ticker: 'TITAN',      isin: 'INE280A01028', sectors: [] },   // consumer durables — not NIFTY FMCG
  { ticker: 'SUNPHARMA',  isin: 'INE044A01036', sectors: ['PHARMA'] },
  { ticker: 'ULTRACEMCO', isin: 'INE481G01011', sectors: [] },   // cement — not NIFTY METAL
  { ticker: 'NESTLEIND',  isin: 'INE239A01024', sectors: ['FMCG'] },
  { ticker: 'WIPRO',      isin: 'INE075A01022', sectors: ['IT'] },
  { ticker: 'BAJAJFINSV', isin: 'INE918I01026', sectors: ['FIN SERVICE'] },
  { ticker: 'TMPV',       isin: 'INE155A01022', sectors: ['AUTO'] },   // Tata Motors PV (post-demerger; CV entity is TMCV)
  { ticker: 'HCLTECH',    isin: 'INE860A01027', sectors: ['IT'] },
  { ticker: 'NTPC',       isin: 'INE733E01010', sectors: ['ENERGY'] },
  { ticker: 'POWERGRID',  isin: 'INE752E01010', sectors: ['ENERGY'] },
  { ticker: 'M&M',        isin: 'INE101A01026', sectors: ['AUTO'] },
  { ticker: 'ONGC',       isin: 'INE213A01029', sectors: ['ENERGY'] },
  { ticker: 'JSWSTEEL',   isin: 'INE019A01038', sectors: ['METAL'] },
  { ticker: 'ADANIENT',   isin: 'INE423A01024', sectors: ['METAL'] },   // real NIFTY METAL constituent
  { ticker: 'ADANIPORTS', isin: 'INE742F01042', sectors: [] },   // ports/services — not NIFTY REALTY
  { ticker: 'TATASTEEL',  isin: 'INE081A01020', sectors: ['METAL'] },
  { ticker: 'TECHM',      isin: 'INE669C01036', sectors: ['IT'] },
  { ticker: 'INDUSINDBK', isin: 'INE095A01012', sectors: ['BANKING'] },
  { ticker: 'HINDALCO',   isin: 'INE038A01020', sectors: ['METAL'] },
  { ticker: 'DRREDDY',    isin: 'INE089A01031', sectors: ['PHARMA'] },
  { ticker: 'CIPLA',      isin: 'INE059A01026', sectors: ['PHARMA'] },
  { ticker: 'BPCL',       isin: 'INE029A01011', sectors: ['ENERGY'] },
  { ticker: 'COALINDIA',  isin: 'INE522F01014', sectors: ['ENERGY'] },
  { ticker: 'GRASIM',     isin: 'INE047A01021', sectors: [] },   // cement/diversified — not NIFTY METAL
  { ticker: 'DIVISLAB',   isin: 'INE361B01024', sectors: ['PHARMA'] },
  { ticker: 'BRITANNIA',  isin: 'INE216A01030', sectors: ['FMCG'] },
  { ticker: 'EICHERMOT',  isin: 'INE066A01021', sectors: ['AUTO'] },
  { ticker: 'APOLLOHOSP', isin: 'INE437A01024', sectors: [] },   // hospitals — not NIFTY PHARMA
  { ticker: 'HEROMOTOCO', isin: 'INE158A01026', sectors: ['AUTO'] },
  { ticker: 'BAJAJ-AUTO', isin: 'INE917I01010', sectors: ['AUTO'] },
  { ticker: 'TATACONSUM', isin: 'INE192A01025', sectors: ['FMCG'] },
  { ticker: 'SBILIFE',    isin: 'INE123W01016', sectors: ['FIN SERVICE'] },
  { ticker: 'HDFCLIFE',   isin: 'INE795G01014', sectors: ['FIN SERVICE'] },
  { ticker: 'SHRIRAMFIN', isin: 'INE721A01047', sectors: ['FIN SERVICE'] },
  { ticker: 'ETERNAL',    isin: 'INE758T01015', sectors: [] },   // consumer services — not NIFTY FMCG
  { ticker: 'PAYTM',      isin: 'INE982J01020', sectors: [] },   // fintech (One 97) — polled for news trending; in no tracked sectoral index

  // ── Sectoral-index constituents (added + API-verified 2026-07-13) ─
  // NIFTY PSU BANK
  { ticker: 'BANKBARODA', isin: 'INE028A01039', sectors: ['PSU BANK', 'BANKING'] },
  { ticker: 'PNB',        isin: 'INE160A01022', sectors: ['PSU BANK', 'BANKING'] },
  { ticker: 'UNIONBANK',  isin: 'INE692A01016', sectors: ['PSU BANK'] },
  { ticker: 'INDIANB',    isin: 'INE562A01011', sectors: ['PSU BANK'] },
  { ticker: 'BANKINDIA',  isin: 'INE084A01016', sectors: ['PSU BANK'] },
  // NIFTY BANK (private-bank additions)
  { ticker: 'FEDERALBNK', isin: 'INE171A01029', sectors: ['BANKING'] },
  { ticker: 'IDFCFIRSTB', isin: 'INE092T01019', sectors: ['BANKING'] },
  { ticker: 'AUBANK',     isin: 'INE949L01017', sectors: ['BANKING'] },
  // NIFTY REALTY
  { ticker: 'DLF',        isin: 'INE271C01023', sectors: ['REALTY'] },
  { ticker: 'GODREJPROP', isin: 'INE484J01027', sectors: ['REALTY'] },
  { ticker: 'OBEROIRLTY', isin: 'INE093I01010', sectors: ['REALTY'] },
  { ticker: 'PRESTIGE',   isin: 'INE811K01011', sectors: ['REALTY'] },
  { ticker: 'PHOENIXLTD', isin: 'INE211B01039', sectors: ['REALTY'] },
  { ticker: 'LODHA',      isin: 'INE670K01029', sectors: ['REALTY'] },
  // NIFTY METAL
  { ticker: 'VEDL',       isin: 'INE205A01025', sectors: ['METAL'] },
  { ticker: 'SAIL',       isin: 'INE114A01011', sectors: ['METAL'] },
  { ticker: 'NMDC',       isin: 'INE584A01023', sectors: ['METAL'] },
  { ticker: 'JINDALSTEL', isin: 'INE749A01030', sectors: ['METAL'] },
  { ticker: 'NATIONALUM', isin: 'INE139A01034', sectors: ['METAL'] },
  { ticker: 'HINDZINC',   isin: 'INE267A01025', sectors: ['METAL'] },
  // NIFTY PHARMA
  { ticker: 'LUPIN',      isin: 'INE326A01037', sectors: ['PHARMA'] },
  { ticker: 'AUROPHARMA', isin: 'INE406A01037', sectors: ['PHARMA'] },
  { ticker: 'BIOCON',     isin: 'INE376G01013', sectors: ['PHARMA'] },
  { ticker: 'TORNTPHARM', isin: 'INE685A01028', sectors: ['PHARMA'] },
  { ticker: 'ZYDUSLIFE',  isin: 'INE010B01027', sectors: ['PHARMA'] },
  // NIFTY FMCG
  { ticker: 'DABUR',      isin: 'INE016A01026', sectors: ['FMCG'] },
  { ticker: 'MARICO',     isin: 'INE196A01026', sectors: ['FMCG'] },
  { ticker: 'GODREJCP',   isin: 'INE102D01028', sectors: ['FMCG'] },
  { ticker: 'COLPAL',     isin: 'INE259A01022', sectors: ['FMCG'] },
  { ticker: 'VBL',        isin: 'INE200M01039', sectors: ['FMCG'] },
  // NIFTY ENERGY
  { ticker: 'IOC',        isin: 'INE242A01010', sectors: ['ENERGY'] },
  { ticker: 'TATAPOWER',  isin: 'INE245A01021', sectors: ['ENERGY'] },
  { ticker: 'GAIL',       isin: 'INE129A01019', sectors: ['ENERGY'] },
  { ticker: 'ADANIGREEN', isin: 'INE364U01010', sectors: ['ENERGY'] },
  // NIFTY MEDIA
  { ticker: 'ZEEL',       isin: 'INE256A01028', sectors: ['MEDIA'] },
  { ticker: 'SUNTV',      isin: 'INE424H01027', sectors: ['MEDIA'] },
  { ticker: 'PVRINOX',    isin: 'INE191H01014', sectors: ['MEDIA'] },
  { ticker: 'NETWORK18',  isin: 'INE870H01013', sectors: ['MEDIA'] },
  { ticker: 'DISHTV',     isin: 'INE836F01026', sectors: ['MEDIA'] },
  // NIFTY AUTO
  { ticker: 'TVSMOTOR',   isin: 'INE494B01023', sectors: ['AUTO'] },
  // NIFTY IT
  { ticker: 'MPHASIS',    isin: 'INE356A01018', sectors: ['IT'] },
  { ticker: 'PERSISTENT', isin: 'INE262H01021', sectors: ['IT'] },
].map((e) => ({
  ...e,
  sector:   e.sectors[0] ?? null,          // primary bucket (legacy single-sector field)
  exchange: 'NSE_CM',                      // canonical exchange tag used elsewhere
  key:      `NSE_EQ|${e.isin}`,            // Upstox instrument key
}));

// ── Indices (canonical label → Upstox key) ────────────────────────
// indexType drives the broadcast channel in marketDataService.

const INDICES = [
  { label: 'NIFTY 50',          key: 'NSE_INDEX|Nifty 50',                  indexType: 'index'  },
  { label: 'NIFTY BANK',        key: 'NSE_INDEX|Nifty Bank',                indexType: 'index'  },
  { label: 'MIDCAP 100',        key: 'NSE_INDEX|NIFTY MIDCAP 100',          indexType: 'index'  },
  { label: 'SENSEX',            key: 'BSE_INDEX|SENSEX',                    indexType: 'index'  },
  { label: 'INDIA VIX',         key: 'NSE_INDEX|India VIX',                 indexType: 'index'  },
  { label: 'NIFTY FIN SERVICE', key: 'NSE_INDEX|Nifty Fin Service',          indexType: 'sector' },
  { label: 'NIFTY IT',          key: 'NSE_INDEX|Nifty IT',                  indexType: 'sector' },
  { label: 'NIFTY AUTO',        key: 'NSE_INDEX|Nifty Auto',                indexType: 'sector' },
  { label: 'NIFTY PHARMA',      key: 'NSE_INDEX|Nifty Pharma',              indexType: 'sector' },
  { label: 'NIFTY FMCG',        key: 'NSE_INDEX|Nifty FMCG',                indexType: 'sector' },
  { label: 'NIFTY REALTY',      key: 'NSE_INDEX|Nifty Realty',              indexType: 'sector' },
  { label: 'NIFTY METAL',       key: 'NSE_INDEX|Nifty Metal',               indexType: 'sector' },
  { label: 'NIFTY ENERGY',      key: 'NSE_INDEX|Nifty Energy',              indexType: 'sector' },
  { label: 'NIFTY MEDIA',       key: 'NSE_INDEX|Nifty Media',               indexType: 'sector' },
  { label: 'NIFTY PSU BANK',    key: 'NSE_INDEX|Nifty PSU Bank',            indexType: 'sector' },
];

// ── Lookup maps ───────────────────────────────────────────────────

const BY_TICKER     = Object.fromEntries(EQUITIES.map((e) => [e.ticker, e]));
const EQ_KEY_TO_SYM = Object.fromEntries(EQUITIES.map((e) => [e.key, e.ticker]));
const IDX_BY_LABEL  = Object.fromEntries(INDICES.map((i) => [i.label, i]));
const IDX_KEY_TO_LABEL = Object.fromEntries(INDICES.map((i) => [i.key, i]));

// Public helpers ───────────────────────────────────────────────────
function getInstruments()          { return EQUITIES; }
function getInstrumentByTicker(t)   { return BY_TICKER[String(t).toUpperCase()] ?? null; }
function getIndexByLabel(label)     { return IDX_BY_LABEL[label] ?? null; }
function getIndexByKey(key)         { return IDX_KEY_TO_LABEL[key] ?? null; }
function symbolForEquityKey(key)    { return EQ_KEY_TO_SYM[key] ?? null; }

function getSectorFor(ticker) {
  return BY_TICKER[String(ticker).toUpperCase()]?.sector ?? null;
}

// { [sector]: [tickers] } — a stock appears under EVERY index it belongs
// to (SBIN counts in PSU BANK, BANKING and FIN SERVICE breadth alike).
function getEquitiesBySector() {
  const out = {};
  for (const e of EQUITIES) {
    for (const s of e.sectors) {
      if (!out[s]) out[s] = [];
      out[s].push(e.ticker);
    }
  }
  return out;
}

module.exports = {
  EQUITIES,
  INDICES,
  getInstruments,
  getInstrumentByTicker,
  getIndexByLabel,
  getIndexByKey,
  symbolForEquityKey,
  getSectorFor,
  getEquitiesBySector,
};
