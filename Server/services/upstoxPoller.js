'use strict';

/**
 * upstoxPoller.js
 * ─────────────────────────────────────────────────────────────────
 * REST fallback for Upstox price data — NOT the steady-state source
 * once the WS feed (upstoxFeed.js) is live. The WS now carries real
 * ltpc ticks for all indices + equities (~1 per underlying tick, no
 * fixed cadence), which is the primary path. This poller exists for:
 *
 *   1. Cold start — fills every cache before the WS's first tick lands
 *      (or if a token is present but the WS hasn't connected yet).
 *   2. Gap-filling — resumes fast polling if the WS disconnects, so
 *      prices don't go stale during a reconnect.
 *   3. OHLC/volume/movers — Upstox's ltpc WS mode carries only
 *      ltp+prevClose, no open/high/low/volume. This poller is still
 *      the only source for those fields and for the pre-sorted
 *      _gainers/_losers lists, so it keeps running at a SLOW cadence
 *      (WS_STEADY_STATE_MS) even while the WS is healthy — just no
 *      longer the fast 3s/10s price-delivery cadence.
 *
 * Index data  → global.indexCache       (keyed by canonical label)
 * Equity data → global.equityQuoteCache  (keyed by symbol)
 *             → global.marketCache        (kept in sync for /live)
 *             → global._gainers / global._losers  (pre-sorted movers)
 *
 * Endpoint: GET https://api.upstox.com/v2/market-quote/quotes
 *           ?instrument_key=NSE_INDEX|Nifty 50,BSE_INDEX|SENSEX,...
 * Response: { data: { "NSE_INDEX:Nifty 50": { last_price, ohlc{...} }, ... } }
 * Note: Upstox echoes keys with ':' instead of '|' in the response map.
 * ─────────────────────────────────────────────────────────────────
 */

const axios           = require('axios');
const instr           = require('./upstoxInstruments');
const tokenMgr        = require('./upstoxTokenManager');
const marketHours     = require('./marketHours');
const { dayRangePct } = require('../utils/dayRange');

const QUOTES_URL = 'https://api.upstox.com/v2/market-quote/quotes';
const HIST_URL   = 'https://api.upstox.com/v2/historical-candle';

// Per-day previous-close cache for indices, keyed by label. Populated
// lazily (once per label per trading day) from the daily-candle history
// when Upstox's live quote lacks net_change. { [label]: { date, close } }.
const _prevCloseCache = {};
let   _prevCloseFetching = false;   // serialize lazy fetches (rate-limit safety)

function _istDateStr() {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

function _ymdUTC(d) { return d.toISOString().split('T')[0]; }

// Fetch the previous session's close for one index from daily candles.
// Returns a number or null. Never throws to the caller.
async function _fetchPrevClose(instrumentKey) {
  const token = tokenMgr.getToken();
  if (!token) return null;
  const to   = _ymdUTC(new Date());
  const from = _ymdUTC(new Date(Date.now() - 5 * 86_400_000));
  const url  = `${HIST_URL}/${encodeURIComponent(instrumentKey)}/day/${to}/${from}`;
  try {
    const res  = await axios.get(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      timeout: 12_000,
    });
    const rows = res.data?.data?.candles;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    // The Upstox v2 /historical-candle/.../day/ endpoint returns ONLY
    // completed sessions — today's forming candle is NOT included during a
    // live session (that's the intraday endpoint's job). So rows[0]
    // (newest-first) is the last COMPLETED session, which IS the correct
    // previous close relative to today's live ltp. Do not skip to rows[1].
    const close = Number(rows[0]?.[4]);
    return Number.isFinite(close) && close > 0 ? close : null;
  } catch (err) {
    console.warn(`[UpstoxPoller] prevClose fetch failed for ${instrumentKey}:`, err.response?.data?.errors?.[0]?.message ?? err.message);
    return null;
  }
}

// Lazy per-day prevClose lookup. Returns cached value immediately if
// today's is present; otherwise kicks off a sequential fetch (one at a
// time across all missing labels) and returns null for now — the next
// poll cycle will pick up the populated value.
function _getCachedPrevClose(meta) {
  const today  = _istDateStr();
  const cached  = _prevCloseCache[meta.label];
  if (cached && cached.date === today) return cached.close;

  if (!_prevCloseFetching) {
    _prevCloseFetching = true;
    (async () => {
      try {
        const today2 = _istDateStr();
        for (const m of instr.INDICES) {
          const c = _prevCloseCache[m.label];
          if (c && c.date === today2) continue;
          const close = await _fetchPrevClose(m.key);
          if (close != null) _prevCloseCache[m.label] = { date: today2, close };
          await new Promise((r) => setTimeout(r, 300));   // gentle rate-limit spacing
        }
      } finally {
        _prevCloseFetching = false;
      }
    })();
  }
  return null;   // not ready yet this cycle
}

// After hours Upstox still returns last-traded/close prices — keep the
// caches fresh on a slow cadence instead of stopping entirely.
const AFTER_HOURS_MS      = 5 * 60_000;  // indices + equities every 5 min when closed
const COLD_START_MS       = 3_000;       // fast cadence until the WS proves it's ticking
const EQUITY_LIVE_MS      = 10_000;      // equity fast-cadence when market open + WS not healthy
const WS_STEADY_STATE_MS  = 45_000;      // slow gap-fill cadence once WS ticks are flowing
// A WS tick within this window counts as "flowing" — otherwise treat the
// feed as gapped and fall back to the fast cold-start cadence.
const WS_FRESH_MS         = 20_000;

// True once the WS has produced at least one real tick recently — the
// signal this module uses to demote itself from primary to gap-filler.
function _wsIsHealthy() {
  try {
    const feed = require('./upstoxFeed').instance;
    if (!feed.connected) return false;
    const newest = Math.max(
      0,
      ...Object.values(global.indexCache ?? {}).map((e) => e.timestamp ?? 0),
    );
    return newest > 0 && Date.now() - newest < WS_FRESH_MS;
  } catch {
    return false;
  }
}

let _indexTimer  = null;
let _equityTimer = null;
let _running     = false;
// Generation counter — bumped on every start/stop. Each self-re-arming
// chain captures its runId; a stale chain (stopped, or superseded by a
// newer start) sees the mismatch and dies instead of double-polling.
let _runId       = 0;

// Upstox returns response keys with ':' instead of the '|' used in requests.
function _respKey(instrumentKey) { return instrumentKey.replace('|', ':'); }

// ── HTTP helper — single GET to Upstox quotes API ────────────────
async function _fetchQuotes(instrumentKeys) {
  const token = tokenMgr.getToken();
  if (!token) return {};

  try {
    const res = await axios.get(QUOTES_URL, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      params:  { instrument_key: instrumentKeys.join(',') },
      timeout: 10_000,
    });
    return res.data?.data ?? {};
  } catch (err) {
    const msg = err.response?.data?.errors?.[0]?.message ?? err.message;
    console.error('[UpstoxPoller] Fetch error:', msg);
    return {};
  }
}

// ── Index polling ────────────────────────────────────────────────
async function _pollIndices() {
  const quotes = await _fetchQuotes(instr.INDICES.map((i) => i.key));
  if (!quotes || typeof quotes !== 'object') return;
  if (!global.indexCache) global.indexCache = {};

  let updated = 0;
  for (const meta of instr.INDICES) {
    const q = quotes[_respKey(meta.key)] ?? quotes[meta.key];
    if (!q) continue;

    const ltp = q.last_price;
    if (!ltp) continue;

    // Baseline for change vs PREVIOUS close, in priority order:
    //   1. q.net_change (points vs prev close) → derive prevClose = ltp - net_change
    //   2. per-day prevClose cache (daily-candle history, fetched lazily once/day)
    //   3. neither available → change/changePct = null (frontend shows '—').
    // Upstox's ohlc.close during market hours is the RUNNING intraday close
    // (= last_price), NOT the previous close, so it is never used here.
    let change    = null;
    let prevClose = null;
    if (q.net_change != null) {
      change    = Math.round(parseFloat(q.net_change) * 100) / 100;
      prevClose = Math.round((ltp - change) * 100) / 100;
    } else {
      const cachedPrev = _getCachedPrevClose(meta);
      if (cachedPrev != null && cachedPrev > 0) {
        prevClose = cachedPrev;
        change    = Math.round((ltp - prevClose) * 100) / 100;
      }
    }
    const changePct = (change != null && prevClose > 0)
      ? Math.round((change / prevClose) * 10000) / 100
      : null;

    global.indexCache[meta.label] = {
      ticker:    meta.key,
      label:     meta.label,
      ltp,
      close:     prevClose,
      open:      q.ohlc?.open ?? null,
      high:      q.ohlc?.high ?? null,
      low:       q.ohlc?.low  ?? null,
      change,
      changePct,
      indexType: meta.indexType,
      timestamp: Date.now(),
    };
    updated++;

    // Mirror the old index_tick broadcast path so marketDataService re-emits.
    try {
      require('./upstoxFeed').instance.emit('index_tick', {
        ticker:    meta.key,
        label:     meta.label,
        ltp,
        change,
        changePct,
        indexType: meta.indexType,
      });
    } catch { /* feed not ready */ }
  }

  if (updated > 0) console.log(`[UpstoxPoller] ${updated}/${instr.INDICES.length} indices updated`);
}

// ── Equity polling ───────────────────────────────────────────────
async function _pollEquities() {
  const quotes = await _fetchQuotes(instr.EQUITIES.map((e) => e.key));
  if (!quotes || typeof quotes !== 'object') return;
  if (!global.equityQuoteCache) global.equityQuoteCache = {};
  if (!global.marketCache)      global.marketCache      = {};

  // Upstox echoes keys as "NSE_EQ:TRADINGSYMBOL" — build symbol→quote map.
  const bySymbol = {};
  for (const [respKey, q] of Object.entries(quotes)) {
    const sym = respKey.split(':')[1];
    if (sym) bySymbol[sym] = q;
  }

  let updated = 0;
  for (const eq of instr.EQUITIES) {
    const q = bySymbol[eq.ticker];
    if (!q) continue;

    const ltp = parseFloat(q.last_price);
    if (!ltp) continue;

    // Upstox v2 quotes: ohlc.close is the RUNNING session close (= last_price),
    // not the previous close, and change_percentage doesn't exist in the
    // response. net_change is authoritative — derive prevClose from it.
    const change    = q.net_change != null ? Math.round(parseFloat(q.net_change) * 100) / 100 : null;
    const prevClose = change != null
      ? Math.round((ltp - change) * 100) / 100
      : (parseFloat(q.ohlc?.close ?? 0) || null);
    const changePct = change != null && prevClose > 0
      ? Math.round((change / prevClose) * 10000) / 100
      : null;

    global.equityQuoteCache[eq.ticker] = {
      symbol:    eq.ticker,
      ltp,
      change,
      changePct,
      open:      parseFloat(q.ohlc?.open ?? 0) || null,
      high:      parseFloat(q.ohlc?.high ?? 0) || null,
      low:       parseFloat(q.ohlc?.low  ?? 0) || null,
      prevClose: prevClose || null,
      volume:    q.volume ?? null,
      timestamp: Date.now(),
    };

    global.marketCache[eq.ticker] = {
      ticker:    eq.ticker,
      exchange:  'NSE_CM',
      ltp,
      prevClose: prevClose || ltp,
      open:      parseFloat(q.ohlc?.open ?? ltp),
      high:      parseFloat(q.ohlc?.high ?? ltp),
      low:       parseFloat(q.ohlc?.low  ?? ltp),
      volume:    q.volume ?? 0,
      timestamp: Date.now(),
    };
    updated++;
  }

  if (updated === 0) return;

  // Pre-sort movers — use changePct from Upstox directly. Each entry carries
  // the real day range so the client can show LTP position within low–high.
  const _moverShape = (t) => ({
    symbol:      t.symbol,
    ltp:         t.ltp,
    changePct:   t.changePct,
    high:        t.high   ?? null,
    low:         t.low    ?? null,
    volume:      t.volume ?? null,
    dayRangePct: dayRangePct(t.ltp, t.low, t.high),
  });
  const ticks  = Object.values(global.equityQuoteCache).filter((t) => t.changePct != null);
  const sorted = [...ticks].sort((a, b) => b.changePct - a.changePct);
  global._gainers = sorted.slice(0, 10).map(_moverShape);
  global._losers  = sorted.slice(-10).reverse().map(_moverShape);

  const top = global._gainers[0];
  const bot = global._losers[0];
  console.log(
    `[UpstoxPoller] ${updated}/${instr.EQUITIES.length} equities | gainers: ${global._gainers.length} | losers: ${global._losers.length}` +
    (top ? ` | top: ${top.symbol} +${top.changePct}%` : '') +
    (bot ? ` | bot: ${bot.symbol} ${bot.changePct}%`  : ''),
  );
}

// ── Public API (mirrors old indexPoller surface) ─────────────────
// Self-re-arming timers so the cadence adapts to BOTH market state and
// WS health:
//   market closed          → both every 5 min (Upstox returns last close)
//   market open, WS healthy → slow gap-fill cadence (WS is primary; this
//                             poller only refreshes OHLC/volume/movers)
//   market open, WS NOT healthy (cold start or disconnected) → fast
//                             cadence, acting as the primary price source
//                             until the WS proves itself again

function _armIndexTimer(liveIntervalMs, runId) {
  if (runId !== _runId) return;   // stale chain — a stop/start superseded us
  const delay = !marketHours.isMarketOpen()
    ? AFTER_HOURS_MS
    : _wsIsHealthy() ? WS_STEADY_STATE_MS : liveIntervalMs;
  _indexTimer = setTimeout(async () => {
    if (runId !== _runId) return;
    await _pollIndices();
    _armIndexTimer(liveIntervalMs, runId);
  }, delay);
  if (typeof _indexTimer.unref === 'function') _indexTimer.unref();
}

function _armEquityTimer(runId) {
  if (runId !== _runId) return;   // stale chain — a stop/start superseded us
  const delay = !marketHours.isMarketOpen()
    ? AFTER_HOURS_MS
    : _wsIsHealthy() ? WS_STEADY_STATE_MS : EQUITY_LIVE_MS;
  _equityTimer = setTimeout(async () => {
    if (runId !== _runId) return;
    await _pollEquities();
    _armEquityTimer(runId);
  }, delay);
  if (typeof _equityTimer.unref === 'function') _equityTimer.unref();
}

function startPolling(intervalMs = COLD_START_MS) {
  if (_running) {
    console.log('[UpstoxPoller] Already running — start() ignored.');
    return;
  }
  if (!tokenMgr.getToken()) {
    console.warn('[UpstoxPoller] No valid Upstox token — polling disabled.');
    return;
  }
  _running = true;
  const runId = ++_runId;

  console.log(
    `[UpstoxPoller] Started — fallback role: ${intervalMs / 1000}s cold-start cadence, ` +
    `demotes to ${WS_STEADY_STATE_MS / 1000}s gap-fill once the WS feed is ticking ` +
    `(${instr.INDICES.length} indices, ${instr.EQUITIES.length} equities) | after-hours: every ${AFTER_HOURS_MS / 60_000} min`,
  );

  _pollIndices();
  _armIndexTimer(intervalMs, runId);

  setTimeout(() => {
    if (runId !== _runId) return;
    _pollEquities();
    _armEquityTimer(runId);
  }, 3_000);
}

function stopPolling() {
  _running = false;
  _runId++;   // kill any in-flight re-arm chains
  if (_indexTimer)  { clearTimeout(_indexTimer);  _indexTimer  = null; }
  if (_equityTimer) { clearTimeout(_equityTimer); _equityTimer = null; }
}

// Aliases for drop-in compatibility with the old indexPoller import names.
const startIndexPolling = startPolling;
const stopIndexPolling  = stopPolling;

module.exports = { startPolling, stopPolling, startIndexPolling, stopIndexPolling, pollIndices: _pollIndices };
