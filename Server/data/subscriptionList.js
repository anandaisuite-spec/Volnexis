'use strict';

const fs   = require('fs');
const path = require('path');

const INSTRUMENTS_PATH = path.join(__dirname, 'instruments.json');

// Symbols to always include and subscribe first regardless of any cap.
const PRIORITY_SYMBOLS = new Set([
  'RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'HINDUNILVR', 'SBIN',
  'BHARTIARTL', 'ITC', 'KOTAKBANK', 'LT', 'AXISBANK', 'BAJFINANCE', 'ASIANPAINT',
  'MARUTI', 'TITAN', 'SUNPHARMA', 'ULTRACEMCO', 'NESTLEIND', 'WIPRO', 'BAJAJFINSV',
  'TATAMOTORS', 'HCLTECH', 'NTPC', 'POWERGRID', 'M&M', 'ONGC', 'JSWSTEEL',
  'ADANIENT', 'ADANIPORTS', 'TATASTEEL', 'TECHM', 'INDUSINDBK', 'HINDALCO',
  'DRREDDY', 'CIPLA', 'BPCL', 'COALINDIA', 'GRASIM', 'DIVISLAB', 'BRITANNIA',
  'EICHERMOT', 'APOLLOHOSP', 'HEROMOTOCO', 'BAJAJ-AUTO', 'TATACONSUM', 'SBILIFE',
  'HDFCLIFE', 'SHRIRAMFIN', 'LTIM', 'ZOMATO', 'PAYTM', 'NYKAA', 'DMART',
  'PIDILITIND', 'SIEMENS', 'ABB', 'BOSCHLTD', 'VEDL', 'TRENT', 'UPL',
]);

let _cached = null;

function getSubscriptionTokens() {
  if (_cached) return _cached;

  if (!fs.existsSync(INSTRUMENTS_PATH)) {
    console.warn('[Instruments] angel_instruments.json not found. Falling back to hardcoded list.');
    return (_cached = { nseEquity: [], bseEquity: [], nseIndices: [], bseIndices: [] });
  }

  const all = JSON.parse(fs.readFileSync(INSTRUMENTS_PATH, 'utf-8'));

  // NSE equity: symbol ends in -EQ, instrumenttype is ''
  const nseEquity = all
    .filter(i => i.exch_seg === 'NSE' && i.instrumenttype === '' && i.symbol.endsWith('-EQ'))
    .map(i => ({
      ticker:       i.symbol.replace(/-EQ$/, ''),
      token:        String(i.token),
      exchange:     'NSE_CM',
      exchangeType: 1,
      name:         String(i.name ?? '').toUpperCase(),
    }));

  // BSE equity: instrumenttype is '', no -EQ suffix convention on BSE
  // Exclude mutual funds and non-equity junk by requiring numeric-only tokens
  // (BSE equity tokens are 6-digit numbers; derivatives/MF tokens differ).
  const bseEquity = all
    .filter(i => i.exch_seg === 'BSE' && i.instrumenttype === '' && /^\d{6}$/.test(String(i.token)))
    .map(i => ({
      ticker:       String(i.symbol),
      token:        String(i.token),
      exchange:     'BSE_CM',
      exchangeType: 3,
      name:         String(i.name ?? '').toUpperCase(),
    }));

  // NSE indices (AMXIDX, exchangeType 13)
  const nseIndices = all
    .filter(i => i.exch_seg === 'NSE' && i.instrumenttype === 'AMXIDX')
    .map(i => ({
      ticker:       String(i.symbol),
      token:        String(i.token),
      exchange:     'NSE_IDX',
      exchangeType: 13,
    }));

  // BSE indices (AMXIDX, exchangeType 6)
  const bseIndices = all
    .filter(i => i.exch_seg === 'BSE' && i.instrumenttype === 'AMXIDX')
    .map(i => ({
      ticker:       String(i.symbol),
      token:        String(i.token),
      exchange:     'BSE_IDX',
      exchangeType: 6,
    }));

  console.log(
    `[Instruments] Loaded — NSE equity: ${nseEquity.length}` +
    ` | BSE equity: ${bseEquity.length}` +
    ` | NSE indices: ${nseIndices.length}` +
    ` | BSE indices: ${bseIndices.length}`
  );

  _cached = { nseEquity, bseEquity, nseIndices, bseIndices };
  return _cached;
}

module.exports = { getSubscriptionTokens, PRIORITY_SYMBOLS };
