'use strict';

const express        = require('express');
const axios          = require('axios');
const upstoxInstr    = require('../services/upstoxInstruments');
const upstoxFeed     = require('../services/upstoxFeed');
const marketData     = require('../services/marketDataService');
const tradeStore     = require('../services/tradeStore');
const portfolio      = require('../services/portfolioEngine');
const aiService      = require('../services/aiService');
const snapshotSvc    = require('../services/snapshotService');
const intradayPicks  = require('../services/intradayPicks');
const { Errors }     = require('../utils/errorResponse');

const router = express.Router();

// ─── Historical candle helpers ────────────────────────────────────

const VALID_INTERVALS = new Set([
  'ONE_MINUTE', 'THREE_MINUTE', 'FIVE_MINUTE', 'TEN_MINUTE',
  'FIFTEEN_MINUTE', 'THIRTY_MINUTE', 'ONE_HOUR', 'ONE_DAY',
]);

const DEFAULT_DAYS = {
  ONE_MINUTE:     1,
  FIVE_MINUTE:    5,
  FIFTEEN_MINUTE: 10,
  ONE_HOUR:       30,
  ONE_DAY:        365,
};

const { isMarketOpen, IST_OFFSET_MS } = require('../services/marketHours');
const { dayRangePct } = require('../utils/dayRange');

function fmtIst(date) {
  const ist  = new Date(date.getTime() + IST_OFFSET_MS);
  const yyyy = ist.getUTCFullYear();
  const mm   = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const dd   = String(ist.getUTCDate()).padStart(2, '0');
  const hh   = String(ist.getUTCHours()).padStart(2, '0');
  const mi   = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

// ─── Upstox historical-candle helper ──────────────────────────────
// Maps our legacy interval names → Upstox interval strings.
// Endpoint: GET /v2/historical-candle/{instrument_key}/{interval}/{to}/{from}
// Valid Upstox intervals (confirmed from API): 1minute, 30minute, day, week, month
// Hour-level and sub-30-min granularity map to the nearest available interval.

const UPSTOX_HIST_URL = 'https://api.upstox.com/v2/historical-candle';

const UPSTOX_INTERVAL = {
  ONE_MINUTE:     '1minute',
  THREE_MINUTE:   '1minute',
  FIVE_MINUTE:    '1minute',
  TEN_MINUTE:     '30minute',
  FIFTEEN_MINUTE: '30minute',
  THIRTY_MINUTE:  '30minute',
  ONE_HOUR:       '30minute',
  ONE_DAY:        'day',
};

// Calendar date in IST — the market's own timezone. Plain UTC would roll the
// date back a day for every request between 00:00 and 05:30 IST.
function _ymd(date) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().split('T')[0];
}

// IST calendar date for a candle's UNIX-seconds timestamp.
function _istDay(timeSec) { return _ymd(new Date(timeSec * 1000)); }

// Keep only the candles belonging to the latest trading day present.
function _lastSessionOnly(candles) {
  if (candles.length === 0) return candles;
  const lastDay = _istDay(candles[candles.length - 1].time);
  return candles.filter((c) => _istDay(c.time) === lastDay);
}

/**
 * Fetches historical candles from Upstox for an instrument key.
 * Returns { ok, candles?, error? } with candles oldest-first as
 * { time(sec), open, high, low, close, volume }.
 *
 * @param {string} instrumentKey  e.g. "NSE_EQ|INE002A01018" or "NSE_INDEX|Nifty 50"
 * @param {string} interval       legacy interval name (key of UPSTOX_INTERVAL)
 * @param {number} days           lookback window in days
 */
async function fetchUpstoxHistory(instrumentKey, interval, days) {
  const token = require('../services/upstoxTokenManager').getToken();
  if (!token) return { ok: false, error: 'No valid Upstox token — log in via /api/upstox/login' };

  const upstoxInterval = UPSTOX_INTERVAL[interval] ?? UPSTOX_INTERVAL.ONE_DAY;
  const to   = _ymd(new Date());
  const from = _ymd(new Date(Date.now() - days * 86_400_000));
  const url  =
    `${UPSTOX_HIST_URL}/${encodeURIComponent(instrumentKey)}/${upstoxInterval}/${to}/${from}`;

  try {
    const resp = await axios.get(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      timeout: 15_000,
    });
    const rows = resp.data?.data?.candles;
    if (!Array.isArray(rows)) {
      return { ok: false, error: resp.data?.errors?.[0]?.message ?? 'No data from Upstox' };
    }
    const candles = rows
      .map(([ts, open, high, low, close, volume]) => ({
        time:   Math.floor(new Date(ts).getTime() / 1000),
        open:   Number(open),
        high:   Number(high),
        low:    Number(low),
        close:  Number(close),
        volume: Number(volume) || 0,
      }))
      .sort((a, b) => a.time - b.time);
    return { ok: true, candles };
  } catch (err) {
    return { ok: false, error: err.response?.data?.errors?.[0]?.message ?? err.message };
  }
}

/**
 * Fetches the CURRENT day's candles. Upstox's historical-candle endpoint
 * excludes today entirely, so today's session is only reachable here.
 * Minute-level units only — 'day' has no intraday form.
 *
 * Never fatal: on a weekend, holiday, or pre-open there simply is no
 * session yet, and an empty result is the correct answer.
 */
async function fetchUpstoxIntraday(instrumentKey, interval) {
  const upstoxInterval = UPSTOX_INTERVAL[interval] ?? UPSTOX_INTERVAL.ONE_DAY;
  if (upstoxInterval === 'day') return { candles: [] };

  const token = require('../services/upstoxTokenManager').getToken();
  if (!token) return { candles: [] };

  const url =
    `${UPSTOX_HIST_URL}/intraday/${encodeURIComponent(instrumentKey)}/${upstoxInterval}`;

  try {
    const resp = await axios.get(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      timeout: 15_000,
    });
    const rows = resp.data?.data?.candles;
    if (!Array.isArray(rows)) return { candles: [] };
    return {
      candles: rows
        .map(([ts, open, high, low, close, volume]) => ({
          time:   Math.floor(new Date(ts).getTime() / 1000),
          open:   Number(open),
          high:   Number(high),
          low:    Number(low),
          close:  Number(close),
          volume: Number(volume) || 0,
        }))
        .sort((a, b) => a.time - b.time),
    };
  } catch (err) {
    console.warn(`[market/intraday] ${instrumentKey} ${upstoxInterval}:`, err.response?.data?.errors?.[0]?.message ?? err.message);
    return { candles: [] };
  }
}

// GET /api/market/snapshot
router.get('/snapshot', (req, res) => {
  const snap = marketData.getLastSnapshot();
  if (!snap) return Errors.unavailable(res, 'Snapshot not ready yet. Retry in a moment.');
  res.json({ success: true, data: snap });
});

// Label normalization: the feed may send mixed-case or abbreviated labels.
// Maps every known variant → the canonical key the frontend uses in DEFAULT_INDICES / SECTOR_MAP.
const LABEL_NORMALIZE = {
  // Major indices — all known spellings
  'Nifty 50':                 'NIFTY 50',
  'Nifty50':                  'NIFTY 50',
  'NIFTY50':                  'NIFTY 50',
  'Nifty Bank':               'NIFTY BANK',
  'Bank Nifty':               'NIFTY BANK',
  'BANKNIFTY':                'NIFTY BANK',
  'Sensex':                   'SENSEX',
  'BSE Sensex':               'SENSEX',
  'Nifty MidCap 100':         'MIDCAP 100',
  'Nifty Midcap 100':         'MIDCAP 100',
  'NIFTY MID100':             'MIDCAP 100',
  'India VIX':                'INDIA VIX',
  'Nifty VIX':                'INDIA VIX',
  'Nifty Financial Services': 'NIFTY FIN SERVICE',
  'Nifty Fin Services':       'NIFTY FIN SERVICE',
  'NIFTY FIN SERVICES':       'NIFTY FIN SERVICE',
  'Nifty Next 50':            'NIFTY NEXT 50',
  'Nifty Smallcap 100':       'SMALLCAP 100',
  // Sector indices — short labels and full Upstox spellings
  'AUTO':     'NIFTY AUTO',
  'IT':       'NIFTY IT',
  'FMCG':     'NIFTY FMCG',
  'PHARMA':   'NIFTY PHARMA',
  'REALTY':   'NIFTY REALTY',
  'METAL':    'NIFTY METAL',
  'ENERGY':   'NIFTY ENERGY',
  'MEDIA':    'NIFTY MEDIA',
  'PSU BANK': 'NIFTY PSU BANK',
  // Sector long-form aliases
  'Nifty IT':       'NIFTY IT',
  'Nifty Auto':     'NIFTY AUTO',
  'Nifty Pharma':   'NIFTY PHARMA',
  'Nifty FMCG':     'NIFTY FMCG',
  'Nifty Realty':   'NIFTY REALTY',
  'Nifty Metal':    'NIFTY METAL',
  'Nifty Energy':   'NIFTY ENERGY',
  'Nifty Media':    'NIFTY MEDIA',
  'Nifty PSU Bank': 'NIFTY PSU BANK',
};

// GET /api/market/live — serves the in-memory poller cache whenever it has
// data (market open OR closed — the poller keeps refreshing every 5 min
// post-close per upstoxPoller.js's AFTER_HOURS_MS cadence, so it already
// self-corrects to the settled close). The MongoDB snapshot is used ONLY
// as a cold-start fallback — e.g. server just restarted after hours and
// the poller hasn't completed its first after-hours cycle yet. This
// avoids ever serving the pre-close (15:28 IST) snapshot tick once the
// live cache is populated. See marketDataService.js's _seedFromSnapshot()
// for the boot-time seed that fills global.indexCache before this route
// is ever hit on a cold start.
router.get('/live', async (req, res) => {
  try {
  const live = isMarketOpen();

  // Feed state piggybacks on this 3s poll so the dashboard badge stays
  // correct even when the /ws socket hiccups.
  const _connected = upstoxFeed.instance.connected;
  const _hasToken  = !!require('../services/upstoxTokenManager').getToken();
  const feedState  = _connected ? 'live' : _hasToken ? 'warming_up' : 'offline';

  const cacheIsEmpty = Object.keys(global.indexCache ?? {}).length === 0;

  if (!live && cacheIsEmpty) {
    // True cold start: no in-memory data at all (e.g. server just booted
    // after hours and _seedFromSnapshot() found nothing, or hasn't run
    // yet). Serve the last saved MongoDB snapshot as a best-effort value.
    const snap = await snapshotSvc.getSnapshot();
    if (snap) {
      const capturedAt = snap.capturedAt ? new Date(snap.capturedAt) : null;
      const ist = capturedAt ? new Date(capturedAt.getTime() + IST_OFFSET_MS) : null;
      const dataAsOf = ist
        ? `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`
        : null;
      return res.json({
        indices:  snap.indices  ?? {},
        sectors:  snap.sectors  ?? {},
        equities: snap.equities ?? {},
        gainers:  snap.gainers  ?? [],
        losers:   snap.losers   ?? [],
        fx:       snap.fx       ?? {},
        isLive:   false,
        feedState,
        dataAsOf,
      });
    }
    // No snapshot either — fall through to the (empty) live cache path
    // below, which will return empty objects rather than crash.
  }

  const indexCache = global.indexCache ?? {};
  const fxCache    = global._fxCache   ?? null;

  const indices = {};
  for (const [, entry] of Object.entries(indexCache)) {
    if (entry.indexType === 'index' || entry.indexType === 'sector') {
      const rawLabel = entry.label ?? entry.ticker;
      const key = LABEL_NORMALIZE[rawLabel] ?? rawLabel;
      indices[key] = { ltp: entry.ltp, change: entry.change, changePct: entry.changePct };
    }
  }

  const sectors = {};
  for (const [, entry] of Object.entries(indexCache)) {
    if (entry.indexType === 'sector') {
      const rawLabel = entry.label ?? entry.ticker;
      const key = LABEL_NORMALIZE[rawLabel] ?? rawLabel;
      sectors[key] = { ltp: entry.ltp, changePct: entry.changePct };
    }
  }

  // Gainers/losers — prefer pre-sorted equity poller cache (has real close prices).
  // Fall back to marketCache computation when equity poller hasn't run yet.
  let gainers = global._gainers ?? [];
  let losers  = global._losers  ?? [];

  if (gainers.length === 0 && losers.length === 0) {
    // Fallback: derive from WebSocket marketCache (may lack real close for LTP-only packets)
    const movers = [];
    const seen   = new Set();
    for (const [key, tick] of Object.entries(global.marketCache ?? {})) {
      if (!tick?.ltp) continue;
      if (key.includes('|')) continue;
      const symbol = tick.ticker ?? key;
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      const prev = tick.prevClose ?? 0;
      if (prev > 0 && prev !== tick.ltp) {
        const pct = Math.round(((tick.ltp - prev) / prev) * 10000) / 100;
        movers.push({
          symbol,
          ltp:         tick.ltp,
          changePct:   pct,
          high:        tick.high   ?? null,
          low:         tick.low    ?? null,
          volume:      tick.volume ?? null,
          dayRangePct: dayRangePct(tick.ltp, tick.low, tick.high),
        });
      }
    }
    movers.sort((a, b) => b.changePct - a.changePct);
    gainers = movers.filter((m) => m.changePct > 0).slice(0, 10);
    losers  = movers.filter((m) => m.changePct < 0).slice(-10).reverse();
  }

  // Equities map for watchlist — equity poller cache has open/high/low/prevClose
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
    };
  }

  // When closed but serving the (fresh, poller-maintained) in-memory cache,
  // surface the newest tick's own timestamp as "as of" — honest even though
  // it's not the MongoDB snapshot path.
  let dataAsOf = null;
  if (!live) {
    const newestTs = Math.max(0, ...Object.values(indexCache).map((e) => e.timestamp ?? 0));
    if (newestTs > 0) {
      const ist = new Date(newestTs + IST_OFFSET_MS);
      dataAsOf = `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
    }
  }

  res.json({
    indices,
    sectors,
    gainers,
    losers,
    equities,
    fx:       fxCache ? { 'USD/INR': { value: fxCache.value } } : {},
    isLive:   live,
    feedState,
    dataAsOf,
  });
  } catch (err) {
    Errors.serverError(res, 'Failed to fetch market data', err.message);
  }
});

// ── GET /api/market/sector-breadth — real advancers/decliners per sector ──
// Computation lives in services/sectorBreadth.js (shared with the WS
// SECTOR_BREADTH_UPDATE broadcast — one source of truth).
const sectorBreadth = require('../services/sectorBreadth');

router.get('/sector-breadth', (req, res) => {
  try {
    res.json(sectorBreadth.computeSectorBreadth());
  } catch (err) {
    Errors.serverError(res, 'Failed to compute sector breadth', err.message);
  }
});

// GET /api/market/intraday-picks?limit=10 — computed activity ranking (not advice)
router.get('/intraday-picks', (req, res) => {
  try {
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 10, 20));
    const { picks, generatedAt, isLive } = intradayPicks.computePicks();
    res.json({ picks: picks.slice(0, limit), generatedAt, isLive });
  } catch (err) {
    Errors.serverError(res, 'Failed to compute intraday picks', err.message);
  }
});

// POST /api/market/snapshot/trigger — force a market-close snapshot now (testing)
// force:true bypasses the post-close staleness guard — this is an explicit
// manual/test action, so the caller is presumed to know the cache may be
// pre-settlement; the response says so rather than silently writing it.
router.post('/snapshot/trigger', async (req, res) => {
  try {
    const payload = await snapshotSvc.takeSnapshot({ force: true });
    const capturedAt = payload.capturedAt ? new Date(payload.capturedAt) : new Date();
    const ist  = new Date(capturedAt.getTime() + IST_OFFSET_MS);
    const hhmm = `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
    res.json({ success: true, message: `Snapshot saved at ${hhmm} IST`, symbols: Object.keys(payload.indices ?? {}).length });
  } catch (err) {
    Errors.serverError(res, 'Snapshot failed', err.message);
  }
});

// GET /api/market/instruments
router.get('/instruments', (req, res) => {
  res.json({
    success: true,
    data: upstoxInstr.getInstruments().map(({ ticker, exchange }) => ({
      ticker, exchange,
    })),
  });
});

// POST /api/market/refresh
router.post('/refresh', async (req, res) => {
  try {
    await marketData.refreshNow();
    res.json({ success: true, message: 'Market data refreshed.', lastUpdated: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/market/status
router.get('/status', (req, res) => {
  const connected = upstoxFeed.instance.connected;
  const hasToken  = !!require('../services/upstoxTokenManager').getToken();
  const state     = connected ? 'live' : hasToken ? 'warming_up' : 'offline';
  res.json({
    success:       true,
    state,
    focusedTicker: marketData.getFocusedTicker(),
    instruments:   upstoxInstr.getInstruments().map((i) => i.ticker),
    pollIntervalMs: parseInt(process.env.POLL_INTERVAL_MS ?? '3000', 10),
  });
});

// GET /api/trades — all trades (open + closed)
router.get('/trades', (req, res) => {
  res.json({ success: true, data: tradeStore.getAllTrades() });
});

// GET /api/performance — aggregated performance metrics
router.get('/performance', (req, res) => {
  res.json({
    success: true,
    data: {
      ...tradeStore.getPerformanceMetrics(),
      portfolio: portfolio.getPortfolioSnapshot(),
    },
  });
});

// GET /api/market/history?symbol=RELIANCE&interval=FIVE_MINUTE&days=5
router.get('/history', async (req, res) => {
  const symbol   = String(req.query.symbol ?? '').toUpperCase().trim();
  const interval = String(req.query.interval ?? 'FIVE_MINUTE').toUpperCase().trim();
  const days     = Math.max(1, Math.min(parseInt(req.query.days, 10) || DEFAULT_DAYS[interval] || 5, 730));

  if (!symbol) {
    return res.json({ success: false, error: 'symbol is required' });
  }
  if (!VALID_INTERVALS.has(interval)) {
    return res.json({ success: false, error: `invalid interval "${interval}"` });
  }

  const inst = upstoxInstr.getInstrumentByTicker(symbol);
  if (!inst) {
    return res.json({ success: false, error: `unknown symbol "${symbol}"` });
  }

  const result = await fetchUpstoxHistory(inst.key, interval, days);
  if (!result.ok) {
    console.error(`[market/history] ${symbol} ${interval} failed:`, result.error);
    return res.json({ success: false, error: result.error });
  }
  res.json({ success: true, data: result.candles });
});

// ─── Index OHLC key map (Upstox instrument keys) ──────────────────

const INDEX_KEYS = {
  'NIFTY 50':          'NSE_INDEX|Nifty 50',
  'NIFTY50':           'NSE_INDEX|Nifty 50',
  'NIFTY BANK':        'NSE_INDEX|Nifty Bank',
  'NIFTYBANK':         'NSE_INDEX|Nifty Bank',
  'SENSEX':            'BSE_INDEX|SENSEX',
  'MIDCAP 100':        'NSE_INDEX|Nifty Midcap 100',
  'INDIA VIX':         'NSE_INDEX|India VIX',
  'NIFTY FIN SERVICE': 'NSE_INDEX|Nifty Financial Services',
};

// Map UI timeframe labels → legacy interval name + lookback days.
// (fetchUpstoxHistory translates the interval name to Upstox unit/interval.)
//
// '1D' means "the most recent traded session", not "the last 24 hours". It
// looks back far enough to clear a weekend plus a multi-day holiday cluster,
// then trims to the newest session found — a 1-calendar-day window renders an
// empty chart every Saturday, Sunday, holiday, and pre-open Monday.
const TF_CONFIG = {
  '1D': { interval: 'FIVE_MINUTE', days: 10,  lastSessionOnly: true },
  '1W': { interval: 'ONE_HOUR',    days: 7    },
  '1M': { interval: 'ONE_DAY',     days: 30   },
  '3M': { interval: 'ONE_DAY',     days: 90   },
  '1Y': { interval: 'ONE_DAY',     days: 365  },
  '5Y': { interval: 'ONE_DAY',     days: 1825 },
};

// GET /api/market/ohlc?symbol=NIFTY%2050&timeframe=1M
router.get('/ohlc', async (req, res) => {
  const symbol    = String(req.query.symbol    ?? 'NIFTY 50').trim();
  const timeframe = String(req.query.timeframe ?? '1M').trim();

  const key = INDEX_KEYS[symbol.toUpperCase()] ?? INDEX_KEYS['NIFTY 50'];
  const cfg = TF_CONFIG[timeframe]              ?? TF_CONFIG['1M'];

  const result = await fetchUpstoxHistory(key, cfg.interval, cfg.days);
  if (!result.ok) {
    console.error(`[market/ohlc] ${symbol} ${timeframe} failed:`, result.error);
    return res.status(502).json({ success: false, error: result.error });
  }

  // Today is absent from historical-candle, so pull the live session
  // separately and merge — otherwise the current day never charts.
  const intra = await fetchUpstoxIntraday(key, cfg.interval);

  const byTime = new Map();
  for (const c of [...result.candles, ...intra.candles]) byTime.set(c.time, c);
  let candles = [...byTime.values()].sort((a, b) => a.time - b.time);

  if (cfg.lastSessionOnly) candles = _lastSessionOnly(candles);

  // Which session the chart is actually showing — lets the UI label a
  // closed-market chart with its real date instead of implying "today".
  const sessionDate = candles.length ? _istDay(candles[candles.length - 1].time) : null;

  // /ohlc historically returned time in ms; fetchUpstoxHistory yields seconds.
  res.json({
    success: true,
    symbol,
    timeframe,
    sessionDate,
    candles: candles.map((c) => ({ ...c, time: c.time * 1000 })),
  });
});

// ─── GET /api/market/sentiment — composite 0–100 market mood ──────
// Built ONLY from real inputs already in the process (breadth, VIX,
// NIFTY momentum, news F&G). Each component reports available:false when
// its source is missing; the weighted score renormalizes over available
// components only. Result cached 60s; the momentum candles cached 1h.

const SENTIMENT_TTL   = 60 * 1_000;
const MOMENTUM_TTL    = 60 * 60 * 1_000;
let _sentimentCache   = null;
let _sentimentTime    = 0;
let _momentumCache    = null;   // { min20, max20, lastClose, available }
let _momentumTime     = 0;

function _zoneFromScore(score) {
  if (score <= 20) return 'Extreme Fear';
  if (score <= 40) return 'Fear';
  if (score <= 60) return 'Neutral';
  if (score <= 80) return 'Greed';
  return 'Extreme Greed';
}

// VIX → greed/fear: low VIX = greed (90), high VIX = fear (10), linear
// between VIX 11 and 25. Clamped to [10, 90].
function _vixToScore(vix) {
  if (vix <= 11) return 90;
  if (vix >= 25) return 10;
  return Math.round(90 - ((vix - 11) / (25 - 11)) * (90 - 10));
}

async function _computeMomentum() {
  if (_momentumCache && Date.now() - _momentumTime < MOMENTUM_TTL) return _momentumCache;
  const result = await fetchUpstoxHistory('NSE_INDEX|Nifty 50', 'ONE_DAY', 30);
  if (!result.ok || !Array.isArray(result.candles) || result.candles.length < 2) {
    _momentumCache = { available: false };
    _momentumTime  = Date.now();
    return _momentumCache;
  }
  const last20 = result.candles.slice(-20);
  const closes = last20.map((c) => c.close);
  const min20  = Math.min(...closes);
  const max20  = Math.max(...closes);
  const lastClose = closes[closes.length - 1];
  _momentumCache = { min20, max20, lastClose, available: true };
  _momentumTime  = Date.now();
  return _momentumCache;
}

router.get('/sentiment', async (req, res) => {
  if (_sentimentCache && Date.now() - _sentimentTime < SENTIMENT_TTL) {
    return res.json(_sentimentCache);
  }

  const eqCache  = global.equityQuoteCache ?? {};
  const idxCache = global.indexCache       ?? {};

  // ── Breadth (30%) — advancers/decliners among tracked equities ──
  let advancers = 0, decliners = 0, flat = 0;
  for (const t of Object.values(eqCache)) {
    const pct = t?.changePct;
    if (pct == null) continue;
    if (pct > 0.1)       advancers++;
    else if (pct < -0.1) decliners++;
    else                 flat++;
  }
  const breadthDenom  = advancers + decliners;
  const breadthScore  = breadthDenom > 0 ? Math.round((advancers / breadthDenom) * 100) : 50;
  // available tracks the denominator that actually PRODUCES the score — when
  // every stock is flat (denom 0), the score is a 50 fallback and must NOT
  // be presented as a real reading or folded into the composite. (Matches
  // the momentum component's zero-range guard below.)
  const breadthAvail  = breadthDenom > 0;

  // ── Volatility (25%) — India VIX ──
  const vixEntry = idxCache['INDIA VIX'];
  const vix      = vixEntry?.ltp ?? null;
  const volAvail = vix != null;
  const volScore = volAvail ? _vixToScore(vix) : 50;

  // ── Momentum (25%) — NIFTY position in 20-session range ──
  let mom;
  try { mom = await _computeMomentum(); }
  catch { mom = { available: false }; }
  const momAvail = mom.available && mom.max20 > mom.min20;
  const momScore = momAvail
    ? Math.round(((mom.lastClose - mom.min20) / (mom.max20 - mom.min20)) * 100)
    : 50;

  // ── News (20%) — F&G score from news.js cache ──
  let fng = null;
  try { fng = require('./news').getFngScore(); } catch { fng = null; }
  const newsAvail = fng != null;
  const newsScore = newsAvail ? fng.score : 50;

  // ── Weighted composite over AVAILABLE components only ──
  const weights = [
    { key: 'breadth',    w: 0.30, score: breadthScore, available: breadthAvail },
    { key: 'volatility', w: 0.25, score: volScore,     available: volAvail },
    { key: 'momentum',   w: 0.25, score: momScore,     available: momAvail },
    { key: 'news',       w: 0.20, score: newsScore,    available: newsAvail },
  ];
  const active   = weights.filter((c) => c.available);
  const totalW   = active.reduce((s, c) => s + c.w, 0);

  // ── Real up/flat/down breadth percentages (must sum to 100) ──
  const totalEq = advancers + decliners + flat;
  let breadthPct = null;   // null, not zeros — a degenerate {0,0,0} would
                            // paint the client's donut as 100% "declining".
  if (totalEq > 0) {
    let up   = Math.round((advancers / totalEq) * 100);
    let down = Math.round((decliners / totalEq) * 100);
    let fl   = 100 - up - down;   // give rounding remainder to flat so it sums to 100
    if (fl < 0) { up += fl; fl = 0; }   // guard against negative from double-round
    breadthPct = { up, flat: fl, down };
  }

  const components = {
    breadth:    { score: breadthScore, advancers, decliners, flat, available: breadthAvail },
    volatility: { score: volScore, vix: vix != null ? Math.round(vix * 100) / 100 : null, available: volAvail },
    momentum:   { score: momScore, available: momAvail },
    news:       { score: newsScore, articleCount: fng?.articleCount ?? 0, available: newsAvail },
  };

  // When NOTHING is available, there is no real composite to report — never
  // return a fabricated 50/Neutral disguised as success:true. The client
  // shows its honest "Sentiment unavailable" state on success:false.
  if (totalW === 0) {
    _sentimentCache = { success: false, error: 'No sentiment components available', components, updatedAt: new Date().toISOString() };
    _sentimentTime  = Date.now();
    return res.json(_sentimentCache);
  }

  const score = Math.round(active.reduce((s, c) => s + c.score * c.w, 0) / totalW);

  _sentimentCache = {
    success: true,
    score,
    zone: _zoneFromScore(score),
    components,
    breadthPct,
    updatedAt: new Date().toISOString(),
  };
  _sentimentTime = Date.now();
  res.json(_sentimentCache);
});

// GET /api/market/analyze/:symbol — structured AI trade analysis (JSON mode)
router.get('/analyze/:symbol', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  try {
    const data = await aiService.analyzeTradeSetup(symbol);
    res.json({ success: true, symbol, data });
  } catch (err) {
    if (err.message.includes('No live')) return Errors.notFound(res, err.message);
    Errors.serverError(res, 'AI analysis failed', err.message);
  }
});

module.exports = router;
