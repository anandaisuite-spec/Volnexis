'use strict';

const express          = require('express');
const router           = express.Router();
const axios            = require('axios');
const logger           = require('../src/config/logger');
const groq             = require('../services/groqClient');
const { Errors }       = require('../utils/errorResponse');

const BASE_URL = 'https://newsapi.org/v2';

// ── Fear & Greed cache ───────────────────────────────────────────
// One cached result shared across all requests; refreshed on expiry.

let _fngCache = null;   // { score, zone, articles, updatedAt }
let _fngTimer = null;   // background refresh setInterval handle

function _fngRefreshMs() {
  const mins = parseInt(process.env.FNG_REFRESH_MINUTES || '30', 10);
  return (isNaN(mins) || mins < 5 ? 30 : mins) * 60 * 1_000;
}

function _zoneFromScore(score) {
  if (score <= 20) return 'Extreme Fear';
  if (score <= 40) return 'Fear';
  if (score <= 60) return 'Neutral';
  if (score <= 80) return 'Greed';
  return 'Extreme Greed';
}

async function _fetchAndScore() {
  const key = process.env.NEWS_API_KEY;
  if (!key) throw new Error('NEWS_API_KEY not configured');

  const url = `${BASE_URL}/everything?` + new URLSearchParams({
    q:        'NSE OR Sensex OR Nifty OR "Indian stock market" OR BSE',
    language: 'en',
    sortBy:   'publishedAt',
    pageSize: '20',
    domains:  INDIA_FINANCIAL_DOMAINS,
    apiKey:   key,
  }).toString();

  let raw;
  try {
    const res = await fetch(url);
    raw = await res.json();
  } catch (err) {
    // Surface the specific NewsAPI error codes so we know what's wrong
    if (err.message?.includes('402') || err.message?.includes('corsNotAllowed')) {
      logger.warn('[FnG] NewsAPI free-tier restriction (corsNotAllowed / 402) — calls must be server-side on localhost');
    }
    throw err;
  }

  if (raw.status !== 'ok') {
    const code = raw.code || '';
    if (code === 'apiKeyInvalid')          logger.warn('[FnG] NewsAPI: invalid API key');
    else if (code === 'rateLimited')        logger.warn('[FnG] NewsAPI: rate limited (100 req/day on free tier)');
    else if (code === 'corsNotAllowed')     logger.warn('[FnG] NewsAPI: CORS blocked — production/custom-domain not supported on free tier');
    else if (code === 'maximumResultsReached') logger.warn('[FnG] NewsAPI: maximum results reached');
    else logger.warn('[FnG] NewsAPI error:', code, raw.message);
    throw new Error(`NewsAPI error: ${raw.message || code}`);
  }

  const articles = filterArticles(
    (raw.articles || [])
      .map((a) => ({
        title:       a.title,
        description: a.description || '',
        url:         a.url,
        source:      a.source?.name,
        publishedAt: a.publishedAt,
      }))
      // Filter [Removed] tombstones from NewsAPI
      .filter((a) => a.title && a.title !== '[Removed]' && !a.title.includes('[Removed]')),
    // no tab → India-market relevance required (F&G is always India-focused)
  );

  if (articles.length === 0) {
    logger.warn('[FnG] No usable articles after filtering — returning neutral 50');
    return { score: 50, zone: 'Neutral', articles: [], updatedAt: new Date().toISOString() };
  }

  // Batch all headlines into one Groq call to stay within the 100 req/day budget
  const headlines = articles.map((a, i) => `${i + 1}. ${a.title}`).join('\n');
  const prompt = [
    'You are a financial sentiment analyst. Score the overall market sentiment for the Indian stock market (NSE/BSE) based on the following headlines.',
    'Return ONLY a single integer from 0 to 100 where:',
    '  0–20 = Extreme Fear, 21–40 = Fear, 41–60 = Neutral, 61–80 = Greed, 81–100 = Extreme Greed.',
    'Do not explain. Output only the integer.',
    '',
    'HEADLINES:',
    headlines,
  ].join('\n');

  let scoreRaw = '50';
  try {
    scoreRaw = await groq.chatCompletion(
      [{ role: 'user', content: prompt }],
      { max_tokens: 5, temperature: 0.1, timeout: 15_000 },
    );
  } catch (err) {
    logger.warn('[FnG] Groq scoring failed, defaulting to 50:', err.message);
  }

  const score = Math.min(100, Math.max(0, parseInt(scoreRaw.trim(), 10) || 50));
  const zone  = _zoneFromScore(score);

  logger.info(`[Sentiment] F&G = ${score} (${zone}) from ${articles.length} articles`);
  return { score, zone, articles, updatedAt: new Date().toISOString() };
}

async function _refreshCache() {
  try {
    _fngCache = await _fetchAndScore();
  } catch (err) {
    logger.error('[FnG] Background refresh failed:', err.message);
  }
}

function _ensureFngInterval() {
  if (_fngTimer) return;
  const ms = _fngRefreshMs();
  _fngTimer = setInterval(_refreshCache, ms);
  if (typeof _fngTimer.unref === 'function') _fngTimer.unref();
  logger.info(`[FnG] Background refresh scheduled every ${ms / 60_000} min`);
}

// ── Tab → query mapping (strict financial keywords) ───────────────
const TAB_QUERIES = {
  'All News':    '"India stock market" OR NSE OR BSE OR Sensex OR Nifty OR RBI OR "Dalal Street" OR "Indian economy"',
  'Market':      'NSE OR BSE OR Sensex OR Nifty50 OR "Indian stock market" OR "Dalal Street"',
  'Stocks':      'NSE stocks OR BSE stocks OR "share price" OR equity OR "stock rally" OR "52-week high"',
  'Global':      'US stock market OR Fed OR "Wall Street" OR "S&P 500" OR Nasdaq OR global markets OR "interest rates"',
  'Economy':     'RBI OR "Indian economy" OR GDP OR inflation India OR "fiscal deficit" OR "monetary policy"',
  'Earnings':    'quarterly results OR "Q4 results" OR earnings OR profit OR revenue OR "net income" India',
  'Crypto':      'Bitcoin OR Ethereum OR cryptocurrency OR crypto market OR blockchain OR "digital assets"',
  'Commodities': 'crude oil OR gold price OR silver OR "commodity market" OR natural gas OR metals',
};

// ── Relevance filters ─────────────────────────────────────────────
// Blocklist alone lets unrelated content through (any article merely
// lacking these words passed) — India tabs also require a POSITIVE
// India-market keyword match.
const IRRELEVANT_KEYWORDS = [
  'weather', 'cricket', 'football', 'bollywood', 'film', 'movie',
  'election', 'heatstroke', 'temperature', 'rain', 'flood', 'disaster',
  'murder', 'crime', 'accident', 'hospital', 'disease', 'covid',
];

const INDIA_MARKET_KEYWORDS = [
  'nse', 'bse', 'sensex', 'nifty', 'rbi', 'sebi', 'dalal street',
  'indian stock', 'indian market', 'indian economy', 'rupee',
  'india inc', 'q1 results', 'q2 results', 'q3 results', 'q4 results',
  'ipo', 'fii', 'dii', 'mutual fund', 'nse india', 'bse india',
];

// Tabs that are intentionally NOT India-specific — no positive-match requirement.
const GLOBAL_TABS = new Set(['Global', 'Crypto', 'Commodities']);

// English-business-source enforcement. Applied to EVERY NewsAPI request
// (`/`, `/breaking`, F&G, market-alerts) so the corpus is economy-focused
// English content at the source, not just post-filtered.
const INDIA_FINANCIAL_DOMAINS = 'economictimes.indiatimes.com,livemint.com,business-standard.com,moneycontrol.com,reuters.com,cnbctv18.com,businesstoday.in,financialexpress.com';

// Reject titles/descriptions containing Indic or other non-Latin scripts —
// NewsAPI's language=en is unreliable, so this is the honest guard: an
// article we can't render in English is filtered out (no translation).
// Covers Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu,
// Kannada, Malayalam, Arabic, and CJK unified ideographs.
const NON_LATIN_RE = /[ऀ-ॿঀ-৿਀-੿઀-૿଀-୿஀-௿ఀ-౿ಀ-೿ഀ-ൿ؀-ۿ一-鿿]/;

function filterArticles(articles, tab) {
  const requireIndiaMatch = !GLOBAL_TABS.has(tab);   // no tab (F&G, breaking) → require
  return articles.filter((a) => {
    const combined = a.title + ' ' + (a.description || '');
    if (NON_LATIN_RE.test(combined)) return false;    // non-Latin script → drop
    const text = combined.toLowerCase();
    if (IRRELEVANT_KEYWORDS.some((kw) => text.includes(kw))) return false;
    if (requireIndiaMatch && !INDIA_MARKET_KEYWORDS.some((kw) => text.includes(kw))) return false;
    return true;
  });
}

// ── Trending symbols — all read from global.equityQuoteCache ─────
// Every symbol is in the tracked universe (upstoxInstruments.js), so
// prices come from the same poller/snapshot path as every other
// real-time widget. Current real tickers: TMPV (post-demerger Tata
// Motors PV) and ETERNAL (ex-Zomato) — not the old labels.
const TRENDING_SYMBOLS = [
  { symbol: 'RELIANCE', name: 'Reliance Industries' },
  { symbol: 'TMPV',     name: 'Tata Motors PV' },
  { symbol: 'ETERNAL',  name: 'Eternal' },
  { symbol: 'PAYTM',    name: 'Paytm' },
  { symbol: 'INFY',     name: 'Infosys' },
];

// ── GET /api/news?tab=Market&page=1 ──────────────────────────────
router.get('/', async (req, res) => {
  if (!process.env.NEWS_API_KEY) {
    return Errors.serverError(res, 'NEWS_API_KEY not configured');
  }

  const tab      = req.query.tab || 'All News';
  const page     = parseInt(req.query.page     || '1', 10);
  const pageSize = parseInt(req.query.pageSize || '9', 10);
  const query    = TAB_QUERIES[tab] || TAB_QUERIES['All News'];

  const params = {
    q:        query,
    language: 'en',
    sortBy:   'publishedAt',
    pageSize: String(pageSize),
    page:     String(page),
    apiKey:   process.env.NEWS_API_KEY,
  };
  // India-specific tabs: restrict to known Indian financial domains.
  // (NewsAPI /everything allows q + domains together; never combine with `sources`.)
  if (!GLOBAL_TABS.has(tab)) params.domains = INDIA_FINANCIAL_DOMAINS;

  const url = `${BASE_URL}/everything?` + new URLSearchParams(params).toString();

  try {
    const response = await fetch(url);
    const data     = await response.json();

    if (data.status !== 'ok') {
      return Errors.serverError(res, data.message || 'NewsAPI error');
    }

    const shaped = (data.articles || []).map((a) => ({
      title:       a.title            || 'No title',
      description: a.description      || '',
      url:         a.url              || '#',
      urlToImage:  a.urlToImage       || null,
      source:      a.source?.name     || 'Unknown',
      publishedAt: a.publishedAt      || null,
    }));

    const filtered = filterArticles(shaped, tab);
    res.json({ success: true, data: filtered, totalResults: filtered.length });
  } catch (err) {
    logger.error('[News] Fetch failed', { error: err.message });
    Errors.serverError(res, 'Failed to fetch news', err.message);
  }
});

// ── GET /api/news/breaking — financial headlines for ticker ───────
router.get('/breaking', async (req, res) => {
  if (!process.env.NEWS_API_KEY) {
    return Errors.serverError(res, 'NEWS_API_KEY not configured');
  }

  const url = `${BASE_URL}/everything?` + new URLSearchParams({
    q:        'NSE OR BSE OR Nifty OR Sensex OR RBI OR "stock market" India',
    language: 'en',
    sortBy:   'publishedAt',
    // Fetch a larger raw pool — the India-relevance filter trims it; show top 5.
    pageSize: '15',
    domains:  INDIA_FINANCIAL_DOMAINS,
    apiKey:   process.env.NEWS_API_KEY,
  }).toString();

  try {
    const response = await fetch(url);
    const data     = await response.json();

    if (data.status !== 'ok') {
      return Errors.serverError(res, data.message || 'NewsAPI error');
    }

    // no tab → India relevance required
    const filtered  = filterArticles(data.articles || []).slice(0, 5);
    const headlines = filtered.map((a) => {
      const minsAgo = a.publishedAt
        ? Math.max(1, Math.round((Date.now() - new Date(a.publishedAt).getTime()) / 60_000))
        : null;
      return `${a.title}${minsAgo ? ` · ${minsAgo}m ago` : ''}`;
    });

    res.json({ success: true, data: headlines });
  } catch (err) {
    logger.error('[News] Breaking fetch failed', { error: err.message });
    Errors.serverError(res, 'Failed to fetch breaking news', err.message);
  }
});

// ── GET /api/news/trending-stocks — from the shared quote cache ───
// No second Upstox call: global.equityQuoteCache is filled by
// upstoxPoller (net_change-based math, snapshot-seeded after hours),
// so real last-session prices show even when the market is closed.
router.get('/trending-stocks', (req, res) => {
  const marketHours = require('../services/marketHours');
  const eqCache     = global.equityQuoteCache ?? {};

  const data = TRENDING_SYMBOLS.map((s) => {
    const q = eqCache[s.symbol] ?? null;
    const changePct = q?.changePct ?? null;
    return {
      symbol:        s.symbol,
      name:          s.name,
      price:         q?.ltp != null ? `₹${Number(q.ltp).toLocaleString('en-IN')}` : null,
      change:        changePct != null ? `${changePct >= 0 ? '+' : ''}${changePct}%` : null,
      changePercent: changePct,
      up:            changePct != null ? changePct >= 0 : null,
    };
  });

  res.json({
    success: true,
    live:    marketHours.isMarketOpen(),          // badge: LIVE vs Market Closed
    hasData: data.some((d) => d.price !== null),  // real prices exist (live OR last session)
    data,
  });
});

// ── GET /api/news/most-active — top tracked equities by real volume ─
// Honest replacement for the old hardcoded "Most Searched" list: no
// search tracking exists in this app, so the widget now shows what is
// actually measurable — today's most traded symbols.
router.get('/most-active', (req, res) => {
  const marketHours = require('../services/marketHours');
  const eqCache     = global.equityQuoteCache ?? {};

  const data = Object.values(eqCache)
    .filter((t) => t.volume != null && t.volume > 0)
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 6)
    .map((t) => ({ symbol: t.symbol, volume: t.volume, changePct: t.changePct ?? null }));

  res.json({ success: true, live: marketHours.isMarketOpen(), data });
});

// ── GET /api/news/events — Finnhub Economic Calendar ─────────────
// 1-hour cache; filters high + medium impact; key stays server-side.

let _eventsCache     = null;   // { events, rawEvents, from, to }
let _eventsCacheTime = 0;
const EVENTS_CACHE_TTL = 60 * 60 * 1_000; // 1 hour

// Fetch + cache the Finnhub economic calendar. Shared by /events and
// /market-alerts so neither makes an HTTP self-call. Keeps both the shaped
// events (for /events) and the raw list (for alerts' own filtering).
async function _fetchEconomicEvents() {
  if (_eventsCache && Date.now() - _eventsCacheTime < EVENTS_CACHE_TTL) {
    return _eventsCache;
  }

  const today    = new Date();
  const fromDate = today.toISOString().split('T')[0];
  const toDate   = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1_000).toISOString().split('T')[0];

  const response = await axios.get('https://finnhub.io/api/v1/calendar/economic', {
    params:  { from: fromDate, to: toDate, token: process.env.FINNHUB_API_KEY },
    timeout: 12_000,
  });

  const raw = response.data?.economicCalendar ?? [];

  const events = raw
    .filter((e) => e.impact === 'high' || e.impact === 'medium')
    .slice(0, 10)
    .map((e) => {
      const eventDate = new Date(e.time ?? e.date);
      const daysAway  = Math.ceil((eventDate - today) / (1_000 * 60 * 60 * 24));
      return {
        name:     e.event,
        date:     eventDate.toLocaleDateString('en-IN', { month: 'long', day: 'numeric', year: 'numeric' }),
        daysAway: daysAway <= 0 ? 'Today' : `${daysAway} Day${daysAway === 1 ? '' : 's'}`,
        impact:   e.impact,
        country:  e.country ?? '',
      };
    });

  const result     = { events, rawEvents: raw, from: fromDate, to: toDate };
  _eventsCache     = result;
  _eventsCacheTime = Date.now();
  return result;
}

router.get('/events', async (req, res) => {
  try {
    const result = await _fetchEconomicEvents();
    // Never leak rawEvents to the /events response shape.
    res.json({ events: result.events, from: result.from, to: result.to });
  } catch (err) {
    logger.error('[Events] Finnhub error:', err.message);
    if (_eventsCache) return res.json({ events: _eventsCache.events, from: _eventsCache.from, to: _eventsCache.to });
    res.status(502).json({ error: 'Failed to fetch events', events: [] });
  }
});

// ── GET /api/news/market-alerts ──────────────────────────────────
// Merges (1) policy/economy breaking headlines and (2) upcoming
// high-impact economic events. 10-minute cache. Never fabricates.
const MARKET_ALERT_KEYWORDS = [
  'rbi', 'repo rate', 'monetary policy', 'budget', 'fiscal', 'gst', 'sebi',
  'tariff', 'trade deal', 'export', 'import duty', 'inflation', 'gdp',
  'merger', 'acquisition', 'stake', 'ipo', 'results', 'earnings', 'dividend',
  'buyback', 'government', 'ministry', 'policy', 'regulation', 'sanction',
  'crude', 'opec', 'fed', 'rate cut', 'rate hike',
];

// Word-boundary matcher — a plain includes() would false-match short keywords
// inside unrelated words ("rbi" in "orbit", "fed" in "federal", "ipo" in
// "liposuction"), fabricating relevance. \b anchors keep matches to whole
// words (multi-word phrases like "repo rate" match across the space).
const MARKET_ALERT_RE = new RegExp(
  '\\b(' + MARKET_ALERT_KEYWORDS
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|') + ')\\b',
  'i',
);

let _alertsCache     = null;
let _alertsCacheTime = 0;
const ALERTS_CACHE_TTL = 10 * 60 * 1_000; // 10 minutes

async function _fetchPolicyHeadlines() {
  const key = process.env.NEWS_API_KEY;
  if (!key) return [];

  const url = `${BASE_URL}/everything?` + new URLSearchParams({
    q:        'NSE OR BSE OR Nifty OR Sensex OR RBI OR "stock market" India',
    language: 'en',
    sortBy:   'publishedAt',
    pageSize: '30',
    domains:  INDIA_FINANCIAL_DOMAINS,
    apiKey:   key,
  }).toString();

  const response = await fetch(url);
  const data     = await response.json();
  if (data.status !== 'ok') return [];

  // Apply the shared Latin-script + relevance filter (inherits Fix 5),
  // then keep only economic-impact headlines.
  const filtered = filterArticles(data.articles || []);
  return filtered
    .filter((a) => MARKET_ALERT_RE.test(a.title + ' ' + (a.description || '')))
    .map((a) => ({
      type:   'news',
      text:   a.title,
      source: a.source?.name ?? a.source ?? 'News',
      time:   a.publishedAt,
    }));
}

router.get('/market-alerts', async (req, res) => {
  if (_alertsCache && Date.now() - _alertsCacheTime < ALERTS_CACHE_TTL) {
    return res.json(_alertsCache);
  }

  let newsAlerts  = [];
  let eventAlerts = [];

  try { newsAlerts = await _fetchPolicyHeadlines(); }
  catch (err) { logger.warn('[MarketAlerts] policy headlines failed:', err.message); }

  try {
    const { rawEvents } = await _fetchEconomicEvents();
    const now = Date.now();
    const weekAhead = now + 7 * 24 * 60 * 60 * 1_000;
    eventAlerts = (rawEvents ?? [])
      .filter((e) => e.impact === 'high')
      .map((e) => ({ e, t: new Date(e.time ?? e.date).getTime() }))
      .filter(({ t }) => Number.isFinite(t) && t >= now && t <= weekAhead)
      .map(({ e, t }) => {
        const daysAway = Math.max(0, Math.ceil((t - now) / (1_000 * 60 * 60 * 24)));
        return {
          type:   'event',
          text:   e.event,
          source: e.country ? `Economic Calendar · ${e.country}` : 'Economic Calendar',
          time:   new Date(t).toISOString(),
          impact: 'high',
          daysAway,
        };
      });
  } catch (err) {
    logger.warn('[MarketAlerts] events fetch failed:', err.message);
  }

  // Newest news first, then upcoming events; cap at 10 total.
  newsAlerts.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  const alerts = [...newsAlerts, ...eventAlerts].slice(0, 10);
  const payload = { success: true, alerts };

  // Only cache a genuinely non-empty result for the full 10-minute TTL. An
  // empty result from a transient upstream blip (NewsAPI/Finnhub hiccup)
  // must NOT be locked in for 10 minutes — that would silently suppress
  // real alerts for the whole window even after upstreams recover. Serve
  // the empty payload honestly now, but let the next request retry fresh.
  if (alerts.length > 0) {
    _alertsCache     = payload;
    _alertsCacheTime = Date.now();
  } else {
    _alertsCache     = null;
    _alertsCacheTime = 0;
  }
  res.json(payload);
});

// ── GET /api/news/fear-greed ─────────────────────────────────────
// Returns { score, zone, articles, updatedAt } from the 30-min cache.
// First call triggers a fetch+score; subsequent calls within the window
// return the cached result instantly (no extra NewsAPI quota used).
router.get('/fear-greed', async (req, res) => {
  _ensureFngInterval();

  // Serve cache if fresh
  if (_fngCache) {
    return res.json({ success: true, data: _fngCache, cached: true });
  }

  // First-ever request — fetch synchronously so the caller gets a real value
  try {
    _fngCache = await _fetchAndScore();
    res.json({ success: true, data: _fngCache, cached: false });
  } catch (err) {
    // Graceful fallback: neutral 50 so the gauge still renders
    const fallback = { score: 50, zone: 'Neutral', articles: [], updatedAt: new Date().toISOString() };
    logger.warn('[FnG] Serving fallback neutral score due to error:', err.message);
    res.json({ success: true, data: fallback, cached: false, error: err.message });
  }
});

// ── Shared getters for other routes (no HTTP self-call) ──────────
// market.js's /sentiment reads the F&G score directly from this cache.
// Returns null when no score has been computed yet OR the cache has gone
// stale — if the background refresh (_refreshCache) keeps failing, the old
// score would otherwise sit there forever and get folded into "live"
// sentiment as if fresh. Allow one missed refresh cycle before calling it
// unavailable (2x the refresh interval is a generous margin).
function getFngScore() {
  if (!_fngCache || typeof _fngCache.score !== 'number') return null;
  const ageMs = Date.now() - new Date(_fngCache.updatedAt).getTime();
  if (!Number.isFinite(ageMs) || ageMs > _fngRefreshMs() * 2) return null;
  return {
    score:        _fngCache.score,
    zone:         _fngCache.zone ?? null,
    articleCount: _fngCache.articles?.length ?? 0,
    updatedAt:    _fngCache.updatedAt,
  };
}

router.getFngScore = getFngScore;
module.exports = router;
module.exports.getFngScore = getFngScore;
