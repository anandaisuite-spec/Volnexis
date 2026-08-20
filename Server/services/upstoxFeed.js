'use strict';

/**
 * upstoxFeed.js
 * ─────────────────────────────────────────────────────────────────
 * Upstox WebSocket market-data feed (primary live source).
 * Docs: https://upstox.com/developer/api-documentation/market-data-feeds
 *
 * Primary market-data feed. Exposes the surface
 * that marketDataService / routes depend on:
 *   - instance                        (singleton EventEmitter)
 *   - instance.start() / .stop()
 *   - instance.connected
 *   - events: 'connected', 'disconnected', 'index_tick', 'tick'
 *   - getInstruments() / getInstrumentByTicker()
 *   - getJwtToken()  → returns the Upstox access token (REST bearer)
 *
 * Upstox streams market data as protobuf binary. We decode it with
 * protobufjs when the schema is available; if not, the REST poller
 * (upstoxPoller) still keeps caches populated, so the app degrades
 * gracefully instead of crashing.
 * ─────────────────────────────────────────────────────────────────
 */

const { EventEmitter } = require('events');
const { WebSocket }    = require('ws');
const axios            = require('axios');
const instr            = require('./upstoxInstruments');
const ind              = require('./indicators');
const risk             = require('./riskEngine');
const tokenMgr         = require('./upstoxTokenManager');

// Current valid access token (manager handles persistence + expiry).
function _accessToken() { return tokenMgr.getToken(); }

// V3 authorize endpoint: returns HTTP 200 + JSON { data: { authorizedRedirectUri } }.
// The signed WSS URL from that response is what we actually connect to.
const AUTHORIZE_URL = 'https://api.upstox.com/v3/feed/market-data-feed/authorize';
const HIST_URL      = 'https://api.upstox.com/v2/historical-candle';
const FRESHNESS_MS  = 35_000;
const CAPITAL_PER_TRADE = 25_000;

// Curated company-name aliases for the 50 tracked stocks (AI symbol resolver).
const COMPANY_NAMES = {
  RELIANCE: 'RELIANCE INDUSTRIES', TCS: 'TATA CONSULTANCY SERVICES TCS',
  HDFCBANK: 'HDFC BANK', INFY: 'INFOSYS', ICICIBANK: 'ICICI BANK',
  HINDUNILVR: 'HINDUSTAN UNILEVER HUL', SBIN: 'STATE BANK OF INDIA SBI',
  BHARTIARTL: 'BHARTI AIRTEL', ITC: 'ITC', KOTAKBANK: 'KOTAK MAHINDRA BANK',
  LT: 'LARSEN TOUBRO L&T', AXISBANK: 'AXIS BANK', BAJFINANCE: 'BAJAJ FINANCE',
  ASIANPAINT: 'ASIAN PAINTS', MARUTI: 'MARUTI SUZUKI', TITAN: 'TITAN COMPANY',
  SUNPHARMA: 'SUN PHARMA', ULTRACEMCO: 'ULTRATECH CEMENT', NESTLEIND: 'NESTLE INDIA',
  WIPRO: 'WIPRO', BAJAJFINSV: 'BAJAJ FINSERV', TMPV: 'TATA MOTORS PASSENGER VEHICLES',
  HCLTECH: 'HCL TECHNOLOGIES', NTPC: 'NTPC', POWERGRID: 'POWER GRID',
  'M&M': 'MAHINDRA MAHINDRA', ONGC: 'OIL NATURAL GAS ONGC', JSWSTEEL: 'JSW STEEL',
  ADANIENT: 'ADANI ENTERPRISES', ADANIPORTS: 'ADANI PORTS', TATASTEEL: 'TATA STEEL',
  TECHM: 'TECH MAHINDRA', INDUSINDBK: 'INDUSIND BANK', HINDALCO: 'HINDALCO',
  DRREDDY: 'DR REDDY', CIPLA: 'CIPLA', BPCL: 'BHARAT PETROLEUM BPCL',
  COALINDIA: 'COAL INDIA', GRASIM: 'GRASIM', DIVISLAB: 'DIVIS LABORATORIES',
  BRITANNIA: 'BRITANNIA', EICHERMOT: 'EICHER MOTORS', APOLLOHOSP: 'APOLLO HOSPITALS',
  HEROMOTOCO: 'HERO MOTOCORP', 'BAJAJ-AUTO': 'BAJAJ AUTO', TATACONSUM: 'TATA CONSUMER',
  SBILIFE: 'SBI LIFE', HDFCLIFE: 'HDFC LIFE', SHRIRAMFIN: 'SHRIRAM FINANCE', ETERNAL: 'ETERNAL ZOMATO',
};

class UpstoxFeed extends EventEmitter {
  constructor() {
    super();
    this.ws                = null;
    this.connected         = false;
    this.reconnectAttempts = 0;
    this.maxReconnects     = 10;
    this._reconnectTimer   = null;
    this._stopped          = false;
  }

  get active() { return this.connected; }

  // ── Lifecycle ───────────────────────────────────────────────────
  start() {
    this._stopped = false;
    this.connect();
  }

  stop() {
    this._stopped = true;
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    this.disconnect();
  }

  async connect() {
    const token = _accessToken();
    if (!token) {
      console.warn('[UpstoxFeed] No valid Upstox token — feed disabled. Log in via /api/upstox/login');
      return;
    }

    // Step 1: get a short-lived signed WSS URL from the v3 authorize endpoint.
    // Returns HTTP 200 + JSON { data: { authorizedRedirectUri, authorized_redirect_uri } }.
    let wssUrl;
    try {
      console.log('[UpstoxFeed] Getting authorized WSS URI (v3)…');
      const res = await axios.get(AUTHORIZE_URL, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        timeout: 10_000,
      });
      wssUrl = res.data?.data?.authorizedRedirectUri ?? res.data?.data?.authorized_redirect_uri;
      if (!wssUrl) throw new Error('No WSS URI in authorize response');
      console.log('[UpstoxFeed] Got signed WSS URI.');
    } catch (err) {
      const status = err.response?.status;
      const body   = err.response?.data;
      console.error('[UpstoxFeed] Authorize failed:', status, JSON.stringify(body));
      // 401/410 → token is dead; invalidate + halt instead of reconnect-looping.
      if (status === 401 || status === 410) {
        tokenMgr.invalidate(`authorize returned HTTP ${status}`);
        console.warn('[UpstoxFeed] Token invalidated — log in via /api/upstox/login to resume.');
        return;
      }
      if (!this._stopped) this._reconnect();
      return;
    }

    // Step 2: open the WebSocket to the signed URL (no auth header needed — signed in the URL).
    console.log('[UpstoxFeed] Connecting to signed WSS URL…');
    this.ws = new WebSocket(wssUrl);
    this.ws.binaryType = 'arraybuffer';

    this.ws.on('open', () => {
      console.log('[UpstoxFeed] ✅ Connected');
      this.connected = true;
      this.reconnectAttempts = 0;
      this.emit('connected');
      setTimeout(() => this._subscribe(), 1_000);
    });

    this.ws.on('message', (data) => this._handleMessage(data));

    this.ws.on('close', (code) => {
      console.log(`[UpstoxFeed] Disconnected — code: ${code}`);
      this.connected = false;
      this.emit('disconnected');
      if (!this._stopped) this._reconnect();
    });

    // Note: on a fast restart (nodemon dev reload, or any stop→start within
    // a few seconds), 1-3 close(1006)+reconnect cycles here in the first
    // ~15s are expected, not an app bug. Confirmed via 3 clean-boot audit
    // runs: with the previous process fully dead first, connect() succeeds
    // on the first attempt every time — the churn only appears when a new
    // connect() lands before Upstox's backend has released the prior
    // connection's slot (2-per-user cap), which our own ws.terminate() on
    // shutdown can't guarantee happens instantly server-side. The existing
    // exponential backoff in _reconnect() self-heals it; the idempotent
    // subscribe/poller guards mean it never produces duplicate data.

    this.ws.on('error', (err) => {
      console.error('[UpstoxFeed] WS error:', err.message);
      this.emit('error', err);
    });
  }

  _subscribe() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    // Indices + all tracked equities in one connection, well within
    // Upstox's 2000/1500 instrument-key limits (currently ~108 total).
    // ltpc mode is sufficient — ltp + prev-close (cp) is all price/
    // change/change% math needs, and it's the lightest payload per tick.
    const instrumentKeys = [
      ...instr.INDICES.map((i) => i.key),
      ...instr.EQUITIES.map((e) => e.key),
    ];

    const subscribeMsg = {
      guid:   'volnexis_sub',
      method: 'sub',
      data:   { mode: 'ltpc', instrumentKeys },
    };

    // Upstox V3 expects the subscription frame as binary, not a JSON string.
    this.ws.send(Buffer.from(JSON.stringify(subscribeMsg)));
    console.log(`[UpstoxFeed] Subscribed to ${instrumentKeys.length} instruments (${instr.INDICES.length} indices + ${instr.EQUITIES.length} equities), mode=ltpc`);
  }

  _handleMessage(rawData) {
    try {
      const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);

      // Some control messages are JSON; market data is protobuf binary.
      let msg = null;
      try { msg = JSON.parse(buf.toString('utf8')); } catch { /* binary */ }

      if (msg) {
        if (msg.type === 'live_feed' && msg.feeds) this._processFeed(msg.feeds);
        return;
      }

      // Binary protobuf path
      const decoded = this._decodeProto(buf);
      if (decoded?.feeds) this._processFeed(decoded.feeds);
    } catch (err) {
      console.error('[UpstoxFeed] Message parse error:', err.message);
    }
  }

  // Load the protobuf decoder once and reuse. Returns a plain JS object
  // with oneofs resolved (marketFF / indexFF populated), or null on error.
  _decodeProto(buf) {
    if (this._protoDecodeFailed) return null;
    try {
      if (!this._protoDecoder) {
        const mod = require('./upstoxProto');
        if (mod.loadError || !mod.decode) throw mod.loadError ?? new Error('upstoxProto not ready');
        this._protoDecoder = mod.decode;
      }
      return this._protoDecoder(buf);
    } catch (err) {
      if (!this._protoWarned) {
        console.warn('[UpstoxFeed] Protobuf decoder unavailable — relying on REST poller for live data.', err.message);
        this._protoWarned = true;
      }
      this._protoDecodeFailed = true;
      return null;
    }
  }

  _processFeed(feeds) {
    if (!feeds) return;
    if (!global.indexCache)       global.indexCache       = {};
    if (!global.equityQuoteCache) global.equityQuoteCache = {};
    if (!global.marketCache)      global.marketCache      = {};

    for (const [instrumentKey, data] of Object.entries(feeds)) {
      if (!instrumentKey) continue;   // defensive: skip malformed/empty map entries

      // V3 proto Feed is itself a oneof: ltpc (our subscribed mode) | fullFeed | firstLevelWithGreeks.
      // fullFeed is itself a oneof: marketFF (equities/F&O) | indexFF (indices).
      // toObject({oneofs:true}) populates only the field(s) actually present.
      const ltpc = data?.ltpc ?? data?.fullFeed?.marketFF?.ltpc ?? data?.fullFeed?.indexFF?.ltpc;
      const ltp   = ltpc?.ltp;
      const close = ltpc?.cp;            // previous day close price
      if (ltp == null) continue;

      const change    = close ? parseFloat((ltp - close).toFixed(2))                   : null;
      const changePct = close ? parseFloat((((ltp - close) / close) * 100).toFixed(2)) : null;
      const now = Date.now();

      const indexMeta = instr.getIndexByKey(instrumentKey);
      if (indexMeta) {
        // ── Index / sector tick ──────────────────────────────────────
        const label     = indexMeta.label;
        const indexType = indexMeta.indexType ?? 'index';
        const ohlcArr    = data?.fullFeed?.indexFF?.marketOHLC?.ohlc ?? [];
        const ohlc       = ohlcArr.find((o) => o.interval === '1d') ?? ohlcArr[0] ?? {};
        const prevIndex  = global.indexCache[label];

        global.indexCache[label] = {
          ticker:    instrumentKey,
          label,
          ltp,
          change,
          changePct,
          // ltpc mode carries no OHLC — preserve whatever the REST poller
          // seeded so open/high/low don't flicker to null on every tick.
          open:      ohlc.open ?? prevIndex?.open ?? null,
          high:      ohlc.high ?? prevIndex?.high ?? null,
          low:       ohlc.low  ?? prevIndex?.low  ?? null,
          indexType,
          timestamp: now,
        };

        this.emit('index_tick', { ticker: instrumentKey, label, ltp, change, changePct, indexType });
        continue;
      }

      const symbol = instr.symbolForEquityKey(instrumentKey);
      if (symbol) {
        // ── Equity tick ───────────────────────────────────────────────
        const prevEq = global.equityQuoteCache[symbol];
        const prevClose = close ?? prevEq?.prevClose ?? null;

        global.equityQuoteCache[symbol] = {
          symbol,
          ltp,
          change,
          changePct,
          // ltpc mode carries no OHLC/volume — preserve the REST poller's
          // values between ticks rather than nulling them out every time.
          open:      prevEq?.open      ?? null,
          high:      prevEq?.high      ?? null,
          low:       prevEq?.low       ?? null,
          prevClose,
          volume:    prevEq?.volume    ?? null,
          timestamp: now,
        };
        global.marketCache[symbol] = {
          ticker:    symbol,
          exchange:  'NSE_CM',
          ltp,
          prevClose: prevClose || ltp,
          open:      prevEq?.open ?? ltp,
          high:      prevEq?.high ?? ltp,
          low:       prevEq?.low  ?? ltp,
          volume:    prevEq?.volume ?? 0,
          timestamp: now,
        };

        this.emit('tick', {
          ticker: symbol, exchange: 'NSE_CM', ltp,
          open: global.marketCache[symbol].open,
          high: global.marketCache[symbol].high,
          low:  global.marketCache[symbol].low,
          prevClose, volume: global.marketCache[symbol].volume,
          rsi: null, ema9: null, ema21: null, trend: null, signal: null,
        });
      }
    }
  }

  _reconnect() {
    if (this.reconnectAttempts >= this.maxReconnects) {
      console.error('[UpstoxFeed] Max reconnect attempts reached');
      return;
    }
    this.reconnectAttempts++;
    const delay = Math.min(1_000 * 2 ** this.reconnectAttempts, 30_000);
    console.log(`[UpstoxFeed] Reconnecting in ${delay / 1000}s (attempt ${this.reconnectAttempts})`);
    this._reconnectTimer = setTimeout(() => this.connect(), delay);
    if (typeof this._reconnectTimer.unref === 'function') this._reconnectTimer.unref();
  }

  disconnect() {
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.CONNECTING) {
          // Closing a mid-handshake socket always emits 'error' on the ws —
          // detach our handlers and swallow it on the discarded socket.
          this.ws.removeAllListeners();
          this.ws.on('error', () => {});
          this.ws.close();
        } else if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CLOSING) {
          this.ws.terminate();
        }
      } catch { /* already closed */ }
      this.ws = null;
    }
    this.connected = false;
  }
}

// ── Singleton + module-level helpers ─────────────────────────────

const instance = new UpstoxFeed();

function getInstruments()        { return instr.getInstruments(); }
function getInstrumentByTicker(t) { return instr.getInstrumentByTicker(t); }

/**
 * Returns the Upstox access token used as the REST bearer.
 * Returns the current Upstox access token for use as a REST bearer.
 * Async for consistency with callers (market.js, news.js, candleSeeder).
 */
async function getJwtToken() {
  return _accessToken();
}

// ─── AI-helper surface (used by aiService / aiWsService / screenTracker) ───

/**
 * Resolves a ticker / alias / company name → a tracked instrument entry.
 * Scoped to the 50 curated Nifty stocks (sufficient for the AI fallback).
 */
function findSymbol(query) {
  if (!query) return null;
  const q = String(query).toUpperCase().trim();
  if (!q) return null;

  // 1. Exact ticker
  const exact = instr.getInstrumentByTicker(q);
  if (exact) return exact;

  // 2. Prefix match on a single-token query
  if (!/\s/.test(q) && q.length >= 3) {
    const partial = instr.EQUITIES
      .filter((i) => i.ticker.startsWith(q) || q.startsWith(i.ticker))
      .sort((a, b) => Math.abs(a.ticker.length - q.length) - Math.abs(b.ticker.length - q.length))[0];
    if (partial) return partial;
  }

  // 3. Company-name match
  let bestMatch = null;
  let bestScore = 0;
  for (const ticker in COMPANY_NAMES) {
    const name = COMPANY_NAMES[ticker];
    let score = 0;
    if (name.includes(q)) score = q.length + 100;
    for (const t of q.split(/[^A-Z0-9&-]+/).filter((t) => t.length >= 3)) {
      if (name.includes(t)) score += t.length;
    }
    if (score > bestScore) { bestScore = score; bestMatch = instr.getInstrumentByTicker(ticker); }
  }
  return bestMatch;
}

/**
 * Projects the equity-quote cache (filled by upstoxPoller) into the
 * AI-ready summary shape the rest of the app expects.
 */
function getMarketSummary() {
  const eqCache = global.equityQuoteCache ?? {};

  // Lazy require — symbolTracker → marketDataService → upstoxFeed is a
  // cycle at module load, but is resolved by call time.
  let tracker = null;
  try { tracker = require('./symbolTracker'); } catch { /* not available */ }

  return instr.EQUITIES
    .map(({ ticker, exchange }) => {
      const tick = eqCache[ticker];
      if (!tick?.ltp) return null;

      // Real computed signal from the tracker's pure-math scan, when it has
      // one for this symbol (it scans a watchlist, not all 93 equities).
      // Fields stay null when genuinely not computed — never fabricated.
      const sig   = tracker?.getLatestSignal?.(ticker) ?? null;
      const price = Math.round(tick.ltp * 100) / 100;

      // RR from the real levels only; requires a valid risk leg (price above SL).
      const rr = (sig?.rr != null)
        ? sig.rr
        : (sig?.stopLoss != null && sig?.target != null && price > sig.stopLoss)
          ? Math.round(((sig.target - price) / (price - sig.stopLoss)) * 100) / 100
          : null;

      return {
        symbol:      ticker,
        exchange,
        price,
        open:        tick.open  ?? null,
        high:        tick.high  ?? null,
        low:         tick.low   ?? null,
        close:       tick.prevClose ?? null,
        volume:      tick.volume ?? 0,
        rsi:         sig?.rsi   ?? null,
        ema9:        null,                 // tracker computes EMA20/50, not 9/21
        ema21:       null,
        ema20:       sig?.ema20 ?? null,
        ema50:       sig?.ema50 ?? null,
        trend:       sig?.trend  ?? 'sideways',
        signal:      sig?.signal ?? 'INSUFFICIENT',
        stopLoss:    sig?.stopLoss ?? null,
        target:      sig?.target   ?? null,
        rr,
        decision:    null,
        volumeSpike: sig?.volumeSpike ?? false,
        breakout:    false, breakdown: false,
        avgVolume:   null, quantity: null, capitalUsed: null,
      };
    })
    .filter(Boolean);
}

function _ymd(d) { return d.toISOString().split('T')[0]; }

async function _fetchIntradayCandles(instrumentKey) {
  const token = _accessToken();
  // 1-minute candles, last 1 day
  const to   = _ymd(new Date());
  const from = _ymd(new Date(Date.now() - 86_400_000));
  const url  = `${HIST_URL}/${encodeURIComponent(instrumentKey)}/1minute/${to}/${from}`;
  const resp = await axios.get(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    timeout: 15_000,
  });
  const rows = resp.data?.data?.candles;
  if (!Array.isArray(rows)) throw new Error(resp.data?.errors?.[0]?.message ?? 'No data from Upstox');
  return rows
    .map(([ts, o, h, l, c, v]) => ({
      time:   Math.floor(new Date(ts).getTime() / 1000),
      open:   Number(o), high: Number(h), low: Number(l), close: Number(c),
      volume: Number(v) || 0,
    }))
    .sort((a, b) => a.time - b.time);
}

/**
 * Returns one stock's full analysis bundle.
 *  • Fast path: cached live tick from getMarketSummary().
 *  • Slow path: fetch last-day 1-min candles via Upstox REST, recompute
 *    indicators, derive SL/target/RR/decision.
 * Returns null when the symbol is unknown or the REST call fails.
 */
async function getStockData(symbol) {
  if (!symbol) return null;
  const raw      = String(symbol).toUpperCase().trim();
  const resolved = findSymbol(raw);
  const sym      = resolved?.ticker ?? raw;

  // Fast path — live cache
  const existing = getMarketSummary().find((s) => s.symbol === sym);
  if (existing && existing.price != null) return existing;

  // Slow path — REST candles
  const inst = resolved ?? instr.getInstrumentByTicker(sym);
  if (!inst) {
    console.warn(`[UpstoxFeed] getStockData: unknown symbol "${raw}"`);
    return null;
  }

  let candles;
  try {
    candles = await _fetchIntradayCandles(inst.key);
  } catch (err) {
    console.warn(`[UpstoxFeed] getStockData(${sym}) — REST fetch failed: ${err.message}`);
    return null;
  }
  if (!candles.length) {
    return {
      symbol: sym, exchange: inst.exchange, price: null,
      open: null, high: null, low: null, close: null, volume: 0,
      rsi: null, ema9: null, ema21: null, trend: 'sideways', signal: 'INSUFFICIENT',
      stopLoss: null, target: null, rr: null, decision: null,
      volumeSpike: false, breakout: false, breakdown: false,
      avgVolume: null, quantity: null, capitalUsed: null,
    };
  }

  const last    = candles[candles.length - 1];
  const prices  = candles.map((c) => c.close);
  const history = candles.map((c) => ({ t: c.time * 1000, ltp: c.close, volume: c.volume }));

  const ema9      = ind.calculateEMA(prices, 9);
  const ema21     = ind.calculateEMA(prices, 21);
  const rsi       = ind.calculateRSI(prices);
  const trend     = ind.getTrend(prices);
  const avgVolume = ind.getAverageVolume(history);
  const volSpike  = ind.isVolumeSpike(last.volume, avgVolume);
  const breakout  = ind.isBreakout(prices);
  const breakdown = ind.isBreakdown(prices);
  const signal    = ind.generateSignal({ price: last.close, rsi, ema9, ema21, trend, volume: last.volume, history });
  const stopLoss  = risk.calculateStopLoss({ price: last.close, trend });
  const target    = risk.calculateTarget({ price: last.close, trend });

  const slDist = stopLoss ? Math.abs(last.close - stopLoss) : 0;
  const tpDist = target   ? Math.abs(target - last.close)   : 0;
  const rr     = slDist > 0 ? Math.round((tpDist / slDist) * 100) / 100 : null;

  const tradeable = ['BUY', 'SELL', 'STRONG_BUY', 'STRONG_SELL'].includes(signal);
  const decision  = tradeable && rr !== null && rr >= 1.5 ? 'EXECUTE' : 'SKIP';
  const quantity  = last.close > 0 ? Math.floor(CAPITAL_PER_TRADE / last.close) : null;

  return {
    symbol: sym, exchange: inst.exchange,
    price: Math.round(last.close * 100) / 100,
    open: last.open, high: last.high, low: last.low, close: last.close, volume: last.volume,
    rsi, ema9, ema21, trend, signal,
    stopLoss, target, rr, decision,
    volumeSpike: volSpike, breakout, breakdown, avgVolume, quantity,
    capitalUsed: quantity ? Math.round(quantity * last.close * 100) / 100 : null,
  };
}

function getIndexCache() { return global.indexCache ?? {}; }

// Delegates to the single source of truth for NSE/BSE hours.
// Export name kept so existing callers (aiService etc.) don't break.
const { isMarketOpen } = require('./marketHours');

module.exports = {
  instance,
  UpstoxFeed,
  getInstruments,
  getInstrumentByTicker,
  getJwtToken,
  findSymbol,
  getMarketSummary,
  getStockData,
  getIndexCache,
  isMarketOpen,
};
