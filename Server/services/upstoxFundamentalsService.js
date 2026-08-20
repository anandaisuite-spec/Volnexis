'use strict';

/**
 * upstoxFundamentalsService.js
 * ─────────────────────────────────────────────────────────────────
 * Company fundamentals from Upstox (same vendor, same token):
 *   GET /v2/fundamentals/{isin}/key-ratios        (incl. sector values)
 *   GET /v2/fundamentals/{isin}/profile
 *   GET /v2/fundamentals/{isin}/income-statement
 *   GET /v2/fundamentals/{isin}/balance-sheet
 *   GET /v2/fundamentals/{isin}/cash-flow
 *
 * Fundamentals change quarterly, not intraday → 24 h cache per ISIN
 * with in-flight dedupe so chat requests never hammer the API and a
 * cache hit adds zero latency. Every failure degrades to null —
 * callers must render "no fundamentals available", never invent data.
 * ─────────────────────────────────────────────────────────────────
 */

const axios    = require('axios');
const instr    = require('./upstoxInstruments');
const tokenMgr = require('./upstoxTokenManager');

const BASE         = 'https://api.upstox.com/v2/fundamentals';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;   // 24 h — quarterly data

const _cache   = new Map();   // isin → { data, at }
const _inflight = new Map();  // isin → Promise

async function _get(path) {
  const token = tokenMgr.getToken();
  if (!token) return null;
  try {
    const res = await axios.get(`${BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      timeout: 12_000,
    });
    return res.data?.status === 'success' ? res.data.data : null;
  } catch (err) {
    console.warn(`[Fundamentals] ${path} failed:`, err.response?.status ?? err.message);
    return null;
  }
}

// Last N periods of one statement category, oldest → newest.
function _lastPeriods(history, n = 3) {
  if (!Array.isArray(history)) return [];
  return history.slice(0, n).reverse().map((h) => ({
    period: h.period,
    value:  h.value ?? null,
    change: h.change ?? null,
  }));
}

function _category(list, name) {
  return (Array.isArray(list) ? list : []).find((c) => c.category === name)?.history ?? null;
}

/**
 * Fetches + condenses fundamentals for a tracked symbol.
 * @returns {Promise<object|null>} normalized summary or null.
 */
async function getFundamentals(symbol) {
  const meta = instr.getInstrumentByTicker(symbol);
  if (!meta) return null;
  const { isin } = meta;

  const cached = _cache.get(isin);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;
  if (_inflight.has(isin)) return _inflight.get(isin);

  const p = (async () => {
    console.log(`[Fundamentals] cache MISS — fetching ${symbol} (${isin})`);
    const [ratios, profile, income, balance, cashflow] = await Promise.all([
      _get(`/${isin}/key-ratios`),
      _get(`/${isin}/profile`),
      _get(`/${isin}/income-statement`),
      _get(`/${isin}/balance-sheet`),
      _get(`/${isin}/cash-flow`),
    ]);

    // All five failed → nothing real to report.
    if (!ratios && !profile && !income && !balance && !cashflow) return null;

    const data = {
      symbol,
      isin,
      ratios: Array.isArray(ratios)
        ? ratios.map((r) => ({ name: r.name, company: r.company_value, sector: r.sector_value }))
        : [],
      profile: profile?.company_profile
        ? String(profile.company_profile).slice(0, 400)
        : null,
      statementType:  income?.type ?? balance?.type ?? null,          // consolidated/standalone
      statementCycle: income?.time_period ?? null,                    // yearly/quarterly
      unitsIn:        income?.units_in ?? 'crore',
      revenue:         _lastPeriods(_category(income?.income_statement, 'revenue')),
      operatingProfit: _lastPeriods(_category(income?.income_statement, 'operating_profit')),
      netProfit:       _lastPeriods(_category(income?.income_statement, 'net_profit')),
      balance: Array.isArray(balance?.history)
        ? balance.history.slice(0, 3).reverse().map((b) => ({
            period: b.period, totalAsset: b.total_asset ?? null, totalLiability: b.total_liability ?? null,
          }))
        : [],
      operatingCashFlow: _lastPeriods(_category(cashflow?.cash_flow, 'operating')),
      fetchedAt: new Date().toISOString(),
    };

    _cache.set(isin, { data, at: Date.now() });
    return data;
  })().finally(() => _inflight.delete(isin));

  _inflight.set(isin, p);
  return p;
}

module.exports = { getFundamentals };
