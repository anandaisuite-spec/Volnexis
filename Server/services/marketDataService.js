'use strict';

/**
 * marketDataService.js
 * ─────────────────────────────────────────────────────────────────
 * Data priority:
 *   1. LIVE       — ticks from Upstox REST poller (global.marketCache)
 *   2. WARMING UP — poller running, first ticks not yet arrived
 *   3. OFFLINE    — no valid token or poller stopped
 * ─────────────────────────────────────────────────────────────────
 */

const { WebSocket }  = require('ws');
const https          = require('https');
const upstoxFeed     = require('./upstoxFeed');
const ind            = require('./indicatorService');
const tradeStore     = require('./tradeStore');
const portfolio      = require('./portfolioEngine');
const snapshotSvc    = require('./snapshotService');
const marketHours    = require('./marketHours');
const sectorBreadth  = require('./sectorBreadth');
const { startIndexPolling, stopIndexPolling } = require('./upstoxPoller');

const POLL_INTERVAL      = parseInt(process.env.POLL_INTERVAL_MS ?? '3000', 10);
const MOVERS_INTERVAL_MS = 10_000;   // recompute top movers every 10s
const FX_INTERVAL_MS     = 5 * 60_000; // refresh USD/INR every 5 min
const ROLLING_SNAP_MS    = 5 * 60_000; // rolling snapshot every 5 min while market open

// ─── Global cache init (must happen before any tick arrives) ──────

if (!global.marketCache)  global.marketCache  = {};
if (!global.priceHistory) global.priceHistory = {};
if (!global.indexCache)   global.indexCache   = {};

// ─── Module state ─────────────────────────────────────────────────

const _clients       = new Set();
let   _lastSnapshot  = null;
let   _moversTimer   = null;
let   _fxTimer       = null;
let   _rollingSnapTimer = null;
let   _lastBreadthBroadcast = 0;
const BREADTH_BROADCAST_MS  = 4_500;   // once per index-poll burst (~5s cadence)
let   _fxCache       = null;   // { value: 83.12, updatedAt: Date }
const _history       = {};   // ticker → [[dateStr, O, H, L, C, V, 0], …]
let   _focusedTicker = 'RELIANCE';
let   _pollTimer     = null;
let   _isRunning     = false;

// ─── Client management ────────────────────────────────────────────

function addClient(ws) {
  _clients.add(ws);
  if (_lastSnapshot) safeSend(ws, { type: 'market_snapshot', data: _lastSnapshot });
  // Push current performance + trades immediately on connect
  safeSend(ws, { type: 'performance_update', data: _buildPerfPayload() });
  safeSend(ws, { type: 'trades_update',      data: tradeStore.getAllTrades() });
  broadcastStatus();
}

function removeClient(ws) { _clients.delete(ws); }

function handleClientMessage(ws, raw) {
  try {
    const msg = JSON.parse(raw);
    if (msg.type === 'select_ticker' && msg.ticker) {
      _focusedTicker = msg.ticker.toUpperCase();
      if (_lastSnapshot) broadcastSnapshot(_lastSnapshot);
    }
  } catch { /* ignore malformed */ }
}

// ─── Lifecycle ────────────────────────────────────────────────────

async function start() {
  if (_isRunning) return;
  _isRunning = true;
  console.log(`[MarketData] Starting — poll interval ${POLL_INTERVAL}ms`);

  upstoxFeed.instance.on('connected', () => {
    console.log('[MarketData] Upstox feed active.');
    broadcastStatus();
    // Start REST index polling 2s after connect (subscription completes in ~1s)
    setTimeout(startIndexPolling, 2_000);
  });
  upstoxFeed.instance.on('disconnected', () => {
    console.log('[MarketData] Upstox feed disconnected.');
    broadcastStatus();
    // REST polling intentionally NOT stopped — the WS feed and REST poller
    // are independent data paths; polling must survive WS flaps.
  });

  // Label normalization — mirrors LABEL_NORMALIZE in routes/market.js
  const LABEL_NORMALIZE_MDS = {
    'Nifty 50': 'NIFTY 50', 'Nifty50': 'NIFTY 50', 'NIFTY50': 'NIFTY 50',
    'Nifty Bank': 'NIFTY BANK', 'Bank Nifty': 'NIFTY BANK', 'BANKNIFTY': 'NIFTY BANK',
    'Sensex': 'SENSEX', 'BSE Sensex': 'SENSEX',
    'Nifty MidCap 100': 'MIDCAP 100', 'Nifty Midcap 100': 'MIDCAP 100', 'NIFTY MID100': 'MIDCAP 100',
    'India VIX': 'INDIA VIX', 'Nifty VIX': 'INDIA VIX',
    'Nifty Financial Services': 'NIFTY FIN SERVICE', 'Nifty Fin Services': 'NIFTY FIN SERVICE', 'NIFTY FIN SERVICES': 'NIFTY FIN SERVICE',
    'Nifty Next 50': 'NIFTY NEXT 50', 'Nifty Smallcap 100': 'SMALLCAP 100',
    'AUTO': 'NIFTY AUTO', 'IT': 'NIFTY IT', 'FMCG': 'NIFTY FMCG',
    'PHARMA': 'NIFTY PHARMA', 'REALTY': 'NIFTY REALTY', 'METAL': 'NIFTY METAL',
    'ENERGY': 'NIFTY ENERGY', 'MEDIA': 'NIFTY MEDIA', 'PSU BANK': 'NIFTY PSU BANK',
    'Nifty IT': 'NIFTY IT', 'Nifty Auto': 'NIFTY AUTO', 'Nifty Pharma': 'NIFTY PHARMA',
    'Nifty FMCG': 'NIFTY FMCG', 'Nifty Realty': 'NIFTY REALTY', 'Nifty Metal': 'NIFTY METAL',
    'Nifty Energy': 'NIFTY ENERGY', 'Nifty Media': 'NIFTY MEDIA', 'Nifty PSU Bank': 'NIFTY PSU BANK',
  };

  // ── Index / sector ticks from Upstox ─────────────────────────
  upstoxFeed.instance.on('index_tick', (tick) => {
    const normLabel = LABEL_NORMALIZE_MDS[tick.label] ?? tick.label;

    // Belt-and-suspenders: write to indexCache here too, keyed by canonical label.
    // the feed/poller already writes keyed by label; this ensures the
    // REST /live route finds data even if ticker ≠ label (e.g. 'NIFTY 50' vs ticker).
    if (tick.ltp != null) {
      if (!global.indexCache) global.indexCache = {};
      global.indexCache[normLabel] = {
        label:     normLabel,
        ticker:    tick.ticker,
        ltp:       tick.ltp,
        change:    tick.change    ?? null,
        changePct: tick.changePct ?? null,
        indexType: tick.indexType ?? null,
        timestamp: Date.now(),
      };
    }

    if (tick.indexType === 'index') {
      broadcast({
        type:      'INDEX_UPDATE',
        name:      normLabel,
        ltp:       tick.ltp,
        change:    tick.change,
        changePct: tick.changePct,
        ts:        Date.now(),
      });
    } else if (tick.indexType === 'sector') {
      broadcast({
        type:      'SECTOR_UPDATE',
        sector:    normLabel,
        ltp:       tick.ltp,
        changePct: tick.changePct,
        ts:        Date.now(),
      });
      // Piggyback sector breadth on the same tick stream (same /ws channel).
      // Sector ticks arrive in bursts (one per sector per poll) — throttle to
      // one breadth broadcast per burst so clients get it once per poll cycle.
      if (Date.now() - _lastBreadthBroadcast >= BREADTH_BROADCAST_MS) {
        _lastBreadthBroadcast = Date.now();
        try {
          broadcast({ type: 'SECTOR_BREADTH_UPDATE', ...sectorBreadth.computeSectorBreadth() });
        } catch (err) {
          console.warn('[MarketData] Sector breadth broadcast failed:', err.message);
        }
      }
    }
  });

  // ── Equity ticks from Upstox ──────────────────────────────────
  // Broadcast individual equity ticks so the frontend can
  // display live prices for any subscribed NSE/BSE stock.
  upstoxFeed.instance.on('tick', (tick) => {
    broadcast({
      type:      'EQUITY_TICK',
      symbol:    tick.ticker,
      exchange:  tick.exchange,
      ltp:       tick.ltp,
      open:      tick.open,
      high:      tick.high,
      low:       tick.low,
      prevClose: tick.prevClose,
      volume:    tick.volume,
      change:    tick.ltp && tick.prevClose ? Math.round((tick.ltp - tick.prevClose) * 100) / 100 : null,
      changePct: tick.ltp && tick.prevClose && tick.prevClose > 0
                   ? Math.round(((tick.ltp - tick.prevClose) / tick.prevClose) * 10000) / 100
                   : null,
      rsi:       tick.rsi,
      ema9:      tick.ema9,
      ema21:     tick.ema21,
      trend:     tick.trend,
      signal:    tick.signal,
      ts:        Date.now(),
    });
  });

  // ── Top Movers recompute every 20s ────────────────────────────
  _moversTimer = setInterval(_broadcastTopMovers, MOVERS_INTERVAL_MS);
  if (typeof _moversTimer.unref === 'function') _moversTimer.unref();

  // ── USD/INR FX — fetch once now, then every 5 min ─────────────
  _fetchFx();
  _fxTimer = setInterval(_fetchFx, FX_INTERVAL_MS);
  if (typeof _fxTimer.unref === 'function') _fxTimer.unref();

  // ── Market-close snapshot at 3:28pm IST daily ─────────────────
  scheduleMarketCloseSnapshot();

  // ── Rolling snapshot every 5 min during market hours ──────────
  // Keeps the singleton snapshot at most ~5 min stale, so a crash
  // before the 15:28 scheduled snapshot no longer loses the day.
  _rollingSnapTimer = setInterval(async () => {
    if (!marketHours.isMarketOpen()) return;
    if (Object.keys(global.indexCache ?? {}).length === 0) return;
    try {
      await snapshotSvc.takeSnapshot({ logLevel: 'debug' });
    } catch (err) {
      console.warn('[MarketData] Rolling snapshot failed:', err.message);
    }
  }, ROLLING_SNAP_MS);
  if (typeof _rollingSnapTimer.unref === 'function') _rollingSnapTimer.unref();

  // ── Seed caches from the last market-close snapshot ───────────
  // Lets a server restarted after hours serve full real close data.
  await _seedFromSnapshot();

  const hasUpstox = !!require('./upstoxTokenManager').getToken();

  if (hasUpstox) {
    upstoxFeed.instance.start();
  } else {
    console.log('[MarketData] No UPSTOX_ACCESS_TOKEN — feed offline. Refresh via /api/upstox/login.');
    broadcastStatus();
  }

  await tickAndBroadcast();
  _pollTimer = setInterval(tickAndBroadcast, POLL_INTERVAL);
}

function stop() {
  if (_pollTimer)        clearInterval(_pollTimer);
  if (_moversTimer)      clearInterval(_moversTimer);
  if (_fxTimer)          clearInterval(_fxTimer);
  if (_rollingSnapTimer) { clearInterval(_rollingSnapTimer); _rollingSnapTimer = null; }
  stopIndexPolling();
  upstoxFeed.instance.stop();
  _isRunning = false;
  console.log('[MarketData] Stopped.');
}

// ─── Boot-time cache seeding from the market-close snapshot ───────
// Only runs while the market is closed — during open hours live polls
// would immediately overwrite (and might race with) seeded data.

async function _seedFromSnapshot() {
  if (marketHours.isMarketOpen()) return;
  try {
    const snap = await snapshotSvc.getSnapshot();
    if (!snap) return;

    const now = Date.now();

    if (!global.indexCache)       global.indexCache       = {};
    if (!global.equityQuoteCache) global.equityQuoteCache = {};

    // snap.indices holds both index and sector entries (snapshot writer puts
    // sectors into both maps); presence in snap.sectors wins as 'sector'.
    for (const [label, v] of Object.entries(snap.indices ?? {})) {
      if (!v || v.ltp == null) continue;
      global.indexCache[label] = {
        label,
        ltp:       v.ltp,
        change:    v.change    ?? null,
        changePct: v.changePct ?? null,
        indexType: snap.sectors?.[label] ? 'sector' : 'index',
        timestamp: now,
      };
    }
    for (const [label, v] of Object.entries(snap.sectors ?? {})) {
      if (!v || v.ltp == null || global.indexCache[label]) continue;
      global.indexCache[label] = {
        label,
        ltp:       v.ltp,
        change:    null,
        changePct: v.changePct ?? null,
        indexType: 'sector',
        timestamp: now,
      };
    }

    for (const [symbol, eq] of Object.entries(snap.equities ?? {})) {
      if (!eq || eq.ltp == null) continue;
      global.equityQuoteCache[symbol] = { symbol, ...eq, timestamp: now };
    }

    if (Array.isArray(snap.gainers) && snap.gainers.length) global._gainers = snap.gainers;
    if (Array.isArray(snap.losers)  && snap.losers.length)  global._losers  = snap.losers;

    const captured = snap.capturedAt ? new Date(snap.capturedAt).toISOString() : 'unknown';
    console.log(`[Boot] Seeded caches from market-close snapshot (captured ${captured})`);
  } catch (err) {
    console.warn('[Boot] Snapshot cache seeding failed:', err.message);
  }
}

// ─── Broadcast tick ───────────────────────────────────────────────

async function tickAndBroadcast() {
  try {
    const snapshot = buildSnapshotFromCache();
    if (snapshot) {
      _lastSnapshot = snapshot;
      broadcastSnapshot(snapshot);
    }
  } catch (err) {
    console.error('[MarketData] Tick error:', err.message);
  }
  // Push performance + trades on every tick so frontend never needs to poll
  broadcast({ type: 'performance_update', data: _buildPerfPayload() });
  broadcast({ type: 'trades_update',      data: tradeStore.getAllTrades() });
}

// ─── Snapshot from live cache ────────────────────────────────────

function buildSnapshotFromCache() {
  const inputs = [];

  for (const inst of upstoxFeed.getInstruments()) {
    const tick = global.marketCache[inst.ticker];
    if (!tick || !tick.ltp) continue;
    inputs.push({
      inst,
      price:     tick.ltp,
      open:      tick.open      || tick.ltp,
      high:      tick.high      || tick.ltp,
      low:       tick.low       || tick.ltp,
      close:     tick.close     || tick.ltp,
      volume:    tick.volume    || 0,
      prevClose: tick.prevClose || tick.ltp,
    });
  }

  if (inputs.length === 0) return null;
  return buildSnapshotFromData(inputs);
}

// ─── Core snapshot builder (shared by live + sim paths) ──────────

function buildSnapshotFromData(stockInputs) {
  const stocks = [];
  let totalAccuracy = 0;
  let accuracyCount = 0;

  for (const { inst, price, open, high, low, close, volume, prevClose } of stockInputs) {
    if (!price || price === 0) continue;

    const changePercent = prevClose > 0
      ? ind.round(((price - prevClose) / prevClose) * 100, 2)
      : 0;

    // Maintain rolling intraday candle
    if (!_history[inst.ticker]) _history[inst.ticker] = [];
    const hist      = _history[inst.ticker];
    const today     = new Date().toISOString().slice(0, 10);
    const lastCandle = hist[hist.length - 1];
    const lastDate   = lastCandle ? String(lastCandle[0]).slice(0, 10) : '';

    if (lastDate === today) {
      hist[hist.length - 1] = [lastCandle[0], open, high, low, close, volume, 0];
    } else {
      hist.push([new Date().toISOString(), open, high, low, close, volume, 0]);
    }

    const closes  = hist.map((c) => c[4]);
    const highs   = hist.map((c) => c[2]);
    const lows    = hist.map((c) => c[3]);
    const volumes = hist.map((c) => c[5]);

    const rsi     = ind.calculateRSI(closes);
    const macd    = ind.calculateMACD(closes);
    const maCross = ind.calculateMACrossover(closes);
    const atr     = ind.calculateATR(highs, lows, closes);

    const avgVol5   = volumes.length >= 5
      ? volumes.slice(-5).reduce((s, v) => s + v, 0) / 5
      : volume || 1;
    const relVolume = avgVol5 > 0 ? ind.round(volume / avgVol5, 2) : 1.0;

    const range    = high - low;
    const progress = range > 0
      ? Math.max(5, Math.min(98, Math.round(((price - low) / range) * 100)))
      : 50;

    const action     = ind.actionFromRSI(rsi);
    const confidence = ind.deriveConfidence(rsi, Math.abs(changePercent), action);
    totalAccuracy += confidence;
    accuracyCount++;

    stocks.push({
      ticker:   inst.ticker,
      company:  inst.company,
      tag:      inst.tag,
      price:    ind.round(price, 2),
      change:   changePercent,
      note:     ind.generateNote(inst.ticker, rsi, maCross.signal, changePercent),
      progress,
      volume:   relVolume,
      _open:       ind.round(open,  2),
      _high:       ind.round(high,  2),
      _low:        ind.round(low,   2),
      _close:      ind.round(close, 2),
      _rsi:        rsi,
      _macd:       macd,
      _maCross:    maCross,
      _atr:        atr,
      _action:     action,
      _confidence: confidence,
      _inst:       inst,
    });
  }

  if (stocks.length === 0) return null;

  const focus     = stocks.find((s) => s.ticker === _focusedTicker) ?? stocks[0];
  const focusHist = _history[focus.ticker] ?? [];
  const heatTrend = focusHist.length >= 12
    ? focusHist.slice(-12).map((c) => ind.candleHeat(c[1], c[2], c[3], c[4]))
    : [];

  const avgHoldMins   = Math.round(30 + focus._rsi / 3);
  const accuracyRate  = accuracyCount > 0 ? ind.round(totalAccuracy / accuracyCount, 1) : 72.0;
  const volatilityPct = focus._atr > 0 ? ind.round((focus._atr / focus.price) * 100, 2) : 1.5;

  return {
    stocks:         stocks.map(stripPrivate),
    selectedTicker: _focusedTicker,
    stats:          { accuracyRate, avgHoldMins },
    heatTrend,
    analysis: {
      ticker:     focus.ticker,
      exchange:   focus._inst.exchange,
      open:       focus._open,
      high:       focus._high,
      low:        focus._low,
      close:      focus._close,
      rsi:        focus._rsi,
      macdSignal: focus._macd.signal,
      maSignal:   focus._maCross.signal,
      summary:    ind.generateSummary(
        focus.ticker, focus._rsi, focus.change,
        focus._maCross.signal, focus._atr, focus.price,
      ),
      marketCap: focus._inst.marketCap,
      peRatio:   focus._inst.peRatio,
      dayRange:  [focus._low, focus._high],
      atr:       focus._atr,
    },
    decision: {
      action:      focus._action,
      confidence:  focus._confidence,
      riskLabel:   ind.riskLabel(focus._atr, focus.price),
      reasoning:   buildReasoning(focus),
      stopLoss:    ind.round(focus.price * 0.97,  2),
      entryTarget: ind.round(focus.price * 1.005, 2),
      takeProfit:  ind.round(focus.price * 1.08,  2),
      riskReward:  `1:${ind.round(2.5 + Math.max(0, focus.change) / 3, 1)}`,
    },
    live: {
      relativeStrength: ind.round(Math.min(100, focus._rsi * 1.1), 1),
      volatility:       volatilityPct,
      volumeProfile:    focus.volume,
      sentiment:        ind.deriveSentiment(focus.change, focus._rsi),
      screenSharingActive: false,
    },
    lastUpdated: new Date().toISOString(),
    _source: 'live',
  };
}

// ─── Helpers ──────────────────────────────────────────────────────

function stripPrivate(stock) {
  const out = {};
  for (const [k, v] of Object.entries(stock)) {
    if (!k.startsWith('_')) out[k] = v;
  }
  return out;
}

function buildReasoning(focus) {
  const parts = [];
  if (focus._rsi > 60)                               parts.push(`RSI at ${focus._rsi} confirms bullish momentum`);
  else if (focus._rsi < 35)                          parts.push(`RSI at ${focus._rsi} signals oversold conditions`);
  if (focus._macd.signal === 'POSITIVE CROSSOVER')   parts.push('MACD positive crossover');
  if (focus._maCross.signal === 'GOLDEN CROSS')      parts.push('golden cross on MA(20/50)');
  if (focus.change > 1.5)                            parts.push(`price up ${focus.change}% intraday with volume support`);
  if (focus.volume > 1.5)                            parts.push(`relative volume ${focus.volume}x above average`);
  return parts.length > 0
    ? parts.join('; ') + '.'
    : 'Neutral technical setup — wait for confirmation.';
}

// ─── Performance payload helper ───────────────────────────────────

function _buildPerfPayload() {
  try {
    return {
      ...tradeStore.getPerformanceMetrics(),
      portfolio: portfolio.getPortfolioSnapshot(),
    };
  } catch {
    return { totalTrades: 0, winTrades: 0, lossTrades: 0, openTrades: 0, winRate: 0, totalPnL: 0, avgRR: 0, maxDrawdown: 0 };
  }
}

// ─── Broadcast helpers ────────────────────────────────────────────

// ─── Top Movers (Nifty 50 scope) ─────────────────────────────────
// Ranks the 50 Nifty constituent stocks by % change from prevClose.
// Recomputed on interval — not per tick — to avoid flooding clients.

function _broadcastTopMovers() {
  // Prefer the poller's pre-sorted movers (real close prices from REST).
  if (Array.isArray(global._gainers) && global._gainers.length > 0) {
    broadcast({
      type:    'TOP_MOVERS',
      gainers: global._gainers.slice(0, 8),
      losers:  (global._losers ?? []).slice(0, 8),
      scope:   'Nifty 50',
      ts:      Date.now(),
    });
    return;
  }

  const movers = [];
  for (const inst of upstoxFeed.getInstruments()) {
    const tick = global.marketCache[`NSE_CM|${inst.ticker}`]
              ?? global.marketCache[inst.ticker];
    if (!tick?.ltp || !tick?.prevClose || tick.prevClose <= 0) continue;
    const changePct = Math.round(((tick.ltp - tick.prevClose) / tick.prevClose) * 10000) / 100;
    movers.push({ symbol: inst.ticker, ltp: tick.ltp, changePct });
  }

  if (movers.length === 0) return;

  movers.sort((a, b) => b.changePct - a.changePct);
  const gainers = movers.filter((m) => m.changePct > 0).slice(0, 8);
  const losers  = movers.filter((m) => m.changePct < 0).slice(-8).reverse();

  broadcast({ type: 'TOP_MOVERS', gainers, losers, scope: 'Nifty 50', ts: Date.now() });
}

// ─── USD/INR FX (free, server-side, no key required) ─────────────
// Uses exchangerate-api.com open data. Result cached 5 min.
// Falls back to last cached value on error — never sends a fake number.

function _fetchFx() {
  const options = {
    hostname: 'open.er-api.com',
    path:     '/v6/latest/USD',
    method:   'GET',
    timeout:  8_000,
  };

  const req = https.request(options, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      try {
        const json = JSON.parse(body);
        const inr  = json?.rates?.INR;
        if (!inr || typeof inr !== 'number') throw new Error('No INR rate in response');
        const value = Math.round(inr * 100) / 100;
        _fxCache = { value, updatedAt: new Date().toISOString() };
        global._fxCache = _fxCache;
        broadcast({ type: 'FX_UPDATE', pair: 'USD/INR', value, source: 'open.er-api.com', ts: Date.now() });
        console.log(`[MarketData] USD/INR = ₹${value} (FX refresh OK)`);
      } catch (err) {
        console.warn('[MarketData] FX parse error:', err.message);
        if (_fxCache) {
          // Re-broadcast last known value so UI doesn't go blank
          broadcast({ type: 'FX_UPDATE', pair: 'USD/INR', value: _fxCache.value, stale: true, ts: Date.now() });
        }
      }
    });
  });

  req.on('timeout', () => { req.destroy(); console.warn('[MarketData] FX request timed out'); });
  req.on('error',   (err) => console.warn('[MarketData] FX fetch error:', err.message));
  req.end();
}

function broadcastSnapshot(snapshot) {
  broadcast({ type: 'market_snapshot', data: snapshot });
}

function broadcastStatus() {
  const connected = upstoxFeed.instance.connected;
  const hasToken  = !!require('./upstoxTokenManager').getToken();
  const state     = connected ? 'live' : hasToken ? 'warming_up' : 'offline';
  const reason    = connected ? undefined : hasToken ? undefined : 'no_token';
  broadcast({
    type: 'connection_status',
    data: {
      upstoxConnected: connected,
      feedConnected:   connected,
      state,
      ...(reason && { reason }),
      instruments:     upstoxFeed.getInstruments().map((i) => i.ticker),
    },
  });
}

function broadcast(message) {
  const payload = JSON.stringify(message);
  for (const client of _clients) {
    if (client.readyState === WebSocket.OPEN) safeSend(client, payload, true);
  }
}

function safeSend(ws, data, isRaw = false) {
  try { ws.send(isRaw ? data : JSON.stringify(data)); } catch { /* disconnected */ }
}

// ─── Public API ───────────────────────────────────────────────────

function getLastSnapshot()  { return _lastSnapshot; }
function getFocusedTicker() { return _focusedTicker; }
function refreshNow()       { return tickAndBroadcast(); }

/**
 * Returns the raw candle history array for a symbol, or [] if none.
 * Each entry: [dateStr, O, H, L, C, V, 0]
 *
 * @param {string} symbol  Ticker (e.g. 'RELIANCE')
 * @returns {Array}
 */
function getCandleHistory(symbol) {
  return _history[String(symbol).toUpperCase()] ?? [];
}

/**
 * Pre-seeds the candle history for a symbol from historical OHLCV data.
 * Only writes if the store currently has fewer candles than the incoming seed
 * (live ticks have already built up enough data — don't overwrite them).
 *
 * @param {string} symbol  Ticker (e.g. 'RELIANCE')
 * @param {Array}  candles Array of { time, open, high, low, close, volume }
 */
function seedCandleHistory(symbol, candles) {
  if (!Array.isArray(candles) || candles.length === 0) return;
  const ticker = String(symbol).toUpperCase();
  const existing = _history[ticker] ?? [];
  if (existing.length >= candles.length) return;   // live data already richer

  // Convert { time, open, high, low, close, volume } → [dateStr, O, H, L, C, V, 0]
  _history[ticker] = candles.map((c) => [
    new Date(c.time).toISOString(),
    c.open,
    c.high,
    c.low,
    c.close,
    c.volume ?? 0,
    0,
  ]);
}

/**
 * Returns all symbols for which candle history exists.
 * @returns {string[]}
 */
function getTrackedSymbols() {
  return Object.keys(_history);
}

/**
 * Computes and returns the latest indicator snapshot for a symbol
 * directly from the in-memory candle history.
 *
 * Returns null if the symbol has no history at all.
 * Returns an object with { candleCount, ltp, ... } always — callers
 * must check candleCount >= 20 before trusting RSI/MACD/EMA values.
 *
 * @param {string} symbol
 * @returns {object|null}
 */
function getLatestIndicators(symbol) {
  const ticker = String(symbol).toUpperCase();
  const hist   = _history[ticker];
  if (!Array.isArray(hist) || hist.length === 0) return null;

  const closes  = hist.map((c) => c[4]);
  const highs   = hist.map((c) => c[2]);
  const lows    = hist.map((c) => c[3]);
  const volumes = hist.map((c) => c[5]);
  const last    = hist[hist.length - 1];

  const candleCount = hist.length;
  const ltp         = ind.round(last[4], 2);   // last close ≈ LTP
  const high        = ind.round(last[2], 2);
  const low         = ind.round(last[3], 2);
  const volume      = last[5] ?? 0;

  if (candleCount < 20) {
    return { candleCount, ltp, high, low, volume, updatedAt: new Date().toISOString() };
  }

  const rsi    = ind.calculateRSI(closes);
  const macd   = ind.calculateMACD(closes);
  const maCross = ind.calculateMACrossover(closes);
  const atr    = ind.calculateATR(highs, lows, closes);
  const ema20  = maCross.ma20;
  const ema50  = maCross.ma50;

  return {
    candleCount,
    ltp,
    high,
    low,
    volume,
    rsi:        ind.round(rsi, 2),
    macd:       ind.round(macd.macdLine, 4),
    macdSignal: ind.round(macd.signalLine, 4),
    macdHist:   ind.round(macd.histogram, 4),
    macdCross:  macd.signal,
    ema20:      ema20 !== null ? ind.round(ema20, 2) : null,
    ema50:      ema50 !== null ? ind.round(ema50, 2) : null,
    maCross:    maCross.signal,
    atr:        ind.round(atr, 2),
    updatedAt:  new Date().toISOString(),
  };
}

// ─── Market-close snapshot scheduler ─────────────────────────────
// Fires at 15:45 IST every trading day (Mon–Fri) using setTimeout recursion.
// Re-schedules itself so it always runs from the correct next 15:45 IST.
//
// Previously scheduled at 15:28 IST — 2 minutes BEFORE the 15:30 close —
// which froze a pre-settlement tick that could never match the official
// close (diagnosed: raw Upstox settlement matched Groww/NSE; the app's
// snapshot did not). 15:45 gives Upstox 15 minutes to publish settled
// closing prices. This snapshot is now only a cold-start fallback for
// /api/market/live (see routes/market.js) — the live in-memory cache,
// refreshed every 5 min post-close by upstoxPoller.js, is preferred
// whenever it has data at all.

const IST_OFFSET_MS_MDS = 5.5 * 3600 * 1000;

function _msUntilNextSnapshot() {
  const now  = Date.now();
  const ist  = new Date(now + IST_OFFSET_MS_MDS);
  const day  = ist.getUTCDay();  // 0 Sun, 6 Sat

  // Target: 15:45 IST = 10:15 UTC
  const target = new Date(Date.UTC(
    ist.getUTCFullYear(),
    ist.getUTCMonth(),
    ist.getUTCDate(),
    10, 15, 0, 0,
  ));

  let diff = target.getTime() - now;

  // If already past today's 15:28, or today is weekend, advance to next weekday
  if (diff <= 0 || day === 0 || day === 6) {
    let daysAhead = 1;
    if (day === 5) daysAhead = 3;  // Fri → Mon
    if (day === 6) daysAhead = 2;  // Sat → Mon
    target.setUTCDate(target.getUTCDate() + daysAhead);
    diff = target.getTime() - now;
  }
  return diff;
}

function scheduleMarketCloseSnapshot() {
  const delay = _msUntilNextSnapshot();
  const minLeft = Math.round(delay / 60_000);
  console.log(`[Snapshot] Next market-close snapshot scheduled in ${minLeft} min.`);

  setTimeout(async () => {
    try {
      await snapshotSvc.takeSnapshot();
    } catch (err) {
      console.error('[Snapshot] Failed:', err.message);
    }
    scheduleMarketCloseSnapshot();  // reschedule for next trading day
  }, delay);
}

module.exports = {
  start, stop,
  addClient, removeClient, handleClientMessage,
  broadcastStatus,
  getLastSnapshot, getFocusedTicker, refreshNow,
  getCandleHistory, getTrackedSymbols, getLatestIndicators,
  seedCandleHistory,
  scheduleMarketCloseSnapshot,
};
