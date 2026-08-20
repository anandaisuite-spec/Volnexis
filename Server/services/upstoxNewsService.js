'use strict';

/**
 * upstoxNewsService.js
 * ─────────────────────────────────────────────────────────────────
 * Per-instrument news from Upstox (same vendor, same token):
 *   GET /v2/news?category=instrument_keys&instrument_keys=<key>
 *
 * 1 h cache per instrument key (matches the Finnhub events caching
 * pattern in routes/news.js). Failures return [] — callers show an
 * honest "no recent news" instead of invented headlines.
 * ─────────────────────────────────────────────────────────────────
 */

const axios    = require('axios');
const instr    = require('./upstoxInstruments');
const tokenMgr = require('./upstoxTokenManager');

const NEWS_URL     = 'https://api.upstox.com/v2/news';
const CACHE_TTL_MS = 60 * 60 * 1000;   // 1 h

const _cache = new Map();   // instrumentKey → { items, at }

/**
 * Latest news for a tracked symbol.
 * @returns {Promise<Array<{heading, summary, link, publishedAt}>>}
 */
async function getNews(symbol, limit = 5) {
  const meta = instr.getInstrumentByTicker(symbol);
  if (!meta) return [];
  const { key } = meta;

  const cached = _cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.items.slice(0, limit);

  const token = tokenMgr.getToken();
  if (!token) return [];

  try {
    console.log(`[UpstoxNews] cache MISS — fetching news for ${symbol}`);
    const res = await axios.get(NEWS_URL, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      params:  { category: 'instrument_keys', instrument_keys: key },
      timeout: 12_000,
    });

    const raw = res.data?.data?.[key] ?? [];
    const items = (Array.isArray(raw) ? raw : []).map((n) => ({
      heading:     n.heading ?? n.title ?? '',
      summary:     n.summary ?? '',
      link:        n.article_link ?? n.link ?? null,
      publishedAt: n.published_time ?? n.published_at ?? null,
    })).filter((n) => n.heading);

    _cache.set(key, { items, at: Date.now() });
    return items.slice(0, limit);
  } catch (err) {
    console.warn(`[UpstoxNews] fetch failed for ${symbol}:`, err.response?.status ?? err.message);
    return [];
  }
}

module.exports = { getNews };
