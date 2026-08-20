/**
 * aiService.js
 * ─────────────────────────────────────────────────────────────────
 * Hybrid AI layer — Ollama (local LLM) primary + Groq cloud fallback.
 *
 * Routing:
 *   • Image attached            → Groq vision (Ollama can't handle images)
 *   • Ollama up, no image       → Ollama → fall back to Groq on failure
 *   • Ollama down               → Groq directly
 *   • Both unavailable          → onError / throw
 *
 * Public API (unchanged — aiWsService.js requires no modification):
 *   streamResponse(query, screenFrame, onChunk, onDone, onError)
 *   streamScreenQueryResponse(query, symbol, symbolData, onChunk, onDone, onError)
 *   analyzeTradeSetup(symbol)
 *   clearHistory()
 * ─────────────────────────────────────────────────────────────────
 */

'use strict';

const ollama       = require('./ollamaClient');
const groq         = require('./groqClient');
const marketData   = require('./marketDataService');
const upstoxFeed   = require('./upstoxFeed');
const fundamentals = require('./upstoxFundamentalsService');
const upstoxNews   = require('./upstoxNewsService');
const marketHours  = require('./marketHours');

// ─── Approach-to-close caution ────────────────────────────────────
// From 14:00 IST until the 15:30 close, every signal-mode response
// (BUY/SELL/WAIT in any chat surface) carries this informational line.
// Server-generated text, never LLM output; the signal itself is never
// suppressed. marketHours stays the single source of time truth.

const CLOSING_CAUTION =
  "⚠️ Markets are approaching today's close (3:30 PM IST) — activity and pricing " +
  'can be less reliable in this window. Treat this signal with extra caution.';

// Shown when the configured Groq vision model is retired (404) or the
// preview-tier model is over capacity / down (503, timeout). Honest about
// what broke and points at the path that still works, instead of implying
// the model can see a chart it never actually received.
const VISION_UNAVAILABLE_MSG =
  'Chart image analysis is temporarily unavailable (vision model update required). ' +
  "Type your stock symbol and I'll analyze it from live market data instead.";

// qwen/qwen3.6-27b is PREVIEW tier — 503 "over capacity" is a routine,
// expected failure mode, not an exceptional one. Treat it the same as a
// retired model: degrade honestly rather than answering as if we saw a chart.
function _isModelNotFound(err) {
  const m = err?.message ?? '';
  return m.includes('model_not_found')
      || m.includes('404')
      || m.includes('503')
      || m.includes('over capacity')
      || m.includes('timed out');
}

// ─── Fear & Greed accessor ────────────────────────────────────────
// Lazy require avoids a circular import at module load (routes/news.js
// pulls in services). Returns { score, zone, ... } or null when no fresh
// score exists — news.js applies its own staleness guard, so a null here
// genuinely means "unavailable", never a stale number.
let _getFngScore = null;
function _fngScore() {
  if (!_getFngScore) {
    try { _getFngScore = require('../routes/news').getFngScore; }
    catch { _getFngScore = () => null; }
  }
  try { return _getFngScore?.() ?? null; } catch { return null; }
}

function _closingCaution() {
  return marketHours.isApproachingClose() ? CLOSING_CAUTION : '';
}

// Attaches the caution to a signal-card object (no-op outside the window).
function _withClosingCaution(signalObj) {
  const caution = _closingCaution();
  if (caution && signalObj && typeof signalObj === 'object') signalObj.closingCaution = caution;
  return signalObj;
}

// ─── Advanced signal block (pure math + constrained AI summary) ───
// Attaches a structured, all-computed technical block to a signal
// object for the Advanced card. Indicator math comes from
// indicatorEngine over the same candle store the tracker uses; the
// optional AI Summary is LLM-written but hard-constrained to describe
// ONLY values present in the block (same guardrail pattern as the
// fundamentals feature) — it can never introduce numbers of its own.

const { computeIndicators, buildAdvancedBlock } = require('./indicatorEngine');

// Candles for a symbol, seeding history on demand when the store is cold.
// Symbols outside the tracker watchlist (e.g. BPCL asked for by name in
// chat) have no candles at boot; the seeder caches them, so this costs one
// REST call per symbol. Shared by the prompt builder and the advanced block
// so BOTH see the same real indicator data.
async function _candlesForSeeded(symbol) {
  let candles = _candlesFor(symbol);
  if (candles.length < 20) {
    try {
      const { seedAll } = require('./candleSeeder');
      await seedAll([symbol]);
      candles = _candlesFor(symbol);
    } catch (err) {
      console.warn(`[AIService] on-demand candle seed failed for ${symbol}:`, err.message);
    }
  }
  return candles;
}

function _candlesFor(symbol) {
  try {
    const raw = marketData.getCandleHistory(symbol);
    if (!Array.isArray(raw) || raw.length < 20) return [];
    return raw.slice(-100).map((c) => ({
      open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5] ?? 0,
    }));
  } catch {
    return [];
  }
}

async function _attachAdvancedBlock(signalObj, symbol, mode) {
  if (!signalObj || typeof signalObj !== 'object' || !symbol) return signalObj;

  const candles = await _candlesForSeeded(symbol);
  if (candles.length < 20) return signalObj;   // still no real data → no block, never fake

  const ind = computeIndicators(candles);
  const ltp = candles[candles.length - 1].close;
  const atr = ind.atr14 || 0;
  // Entry/SL/target for RR & risk math. The LLM's own numeric fields are
  // only trusted when they're consistent with the real candle LTP (vision
  // can misread prices from a screen) — otherwise fall back to real
  // ltp + the same ATR multiples the tracker uses. The block's math must
  // never mix an LLM-invented price with real candle values.
  const _sane = (v) => v != null && ltp > 0 && Math.abs(v - ltp) / ltp <= 0.15; // within ±15% of real LTP
  const entry    = _sane(signalObj.entry)    ? signalObj.entry    : ltp;
  const stopLoss = _sane(signalObj.stopLoss) ? signalObj.stopLoss : (atr > 0 ? Math.round((ltp - atr * 1.5) * 100) / 100 : null);
  const target   = _sane(signalObj.target)   ? signalObj.target   : (atr > 0 ? Math.round((ltp + atr * 3.0) * 100) / 100 : null);

  const advanced = buildAdvancedBlock(candles, ind, { entry, stopLoss, target });

  // Write the sanitized values BACK onto the card payload — the header the
  // user sees must show the same real numbers the RR/risk math used, never
  // a hollow or hallucinated LLM field (local-model JSON sometimes returns
  // "" or omits fields entirely).
  signalObj.entry    = entry;
  signalObj.stopLoss = stopLoss;
  signalObj.target   = target;
  if (!signalObj.stock)        signalObj.stock = symbol;
  if (!_sane(signalObj.price)) signalObj.price = ltp;
  const _act = signalObj.action ?? signalObj.decision ?? signalObj.signal;
  if (!_act || !String(_act).trim()) {
    // Same pure-math rule the tracker uses — never leave the header blank.
    const { rsi14, macd, trend } = ind;
    signalObj.action =
      (trend === 'bullish' && rsi14 < 60 && macd.histogram > 0) ? 'BUY'
      : (trend === 'bearish' && rsi14 > 40 && macd.histogram < 0) ? 'SELL'
      : rsi14 > 75 ? 'SELL' : rsi14 < 25 ? 'BUY' : 'WAIT';
  }

  // AI Summary — only for advanced mode (costs an LLM call), and only
  // allowed to restate what's in the block.
  if (mode === 'advanced' && process.env.GROQ_API_KEY) {
    try {
      const prompt = [
        `Computed technical values for ${symbol} (JSON):`,
        JSON.stringify(advanced),
        '',
        'Write a 1–2 sentence factual summary of what these values show.',
        'STRICT RULES:',
        '- Mention ONLY values present in the JSON above. Never invent numbers, levels, or indicators not in it.',
        '- No predictions, no advice, no "should", no "likely" — describe current computed states only.',
        '- Neutral register ("EMA20 is above EMA50", "volume is 1.4× its average").',
        '- Maximum 45 words. Plain text, no markdown.',
      ].join('\n');
      const summary = await groq.chatCompletion(
        [{ role: 'user', content: prompt }],
        { temperature: 0.2, max_tokens: 90, timeout: 12_000 },
      );
      if (summary?.trim()) advanced.aiSummary = summary.trim();
    } catch (err) {
      console.warn(`[AIService] advanced summary failed for ${symbol}:`, err.message);
      // Card renders without the summary — never a made-up one.
    }
  }

  signalObj.advanced = advanced;
  return signalObj;
}

// ─── Symbol resolution ────────────────────────────────────────────
// Map user text / tracked names to canonical NSE tickers.

function resolveSymbol(text, explicitSymbol) {
  if (explicitSymbol) return String(explicitSymbol).toUpperCase();

  const tracked = marketData.getTrackedSymbols();
  const upper   = String(text || '').toUpperCase();

  // Direct match against tracked tickers
  for (const s of tracked) {
    if (upper.includes(s)) return s;
  }

  // Common aliases / abbreviations
  if (upper.includes('HDFC BANK') || upper.includes('HDFCBANK') || upper.includes('HDFC')) return 'HDFCBANK';
  if (upper.includes('ICICI BANK') || upper.includes('ICICIBANK') || upper.includes('ICICI')) return 'ICICIBANK';
  if (upper.includes('RELIANCE') || upper.includes('RIL')) return 'RELIANCE';
  if (upper.includes('SBI') || upper.includes('STATE BANK')) return 'SBIN';
  if (upper.includes('BAJAJ FINANCE') || upper.includes('BAJFINANCE')) return 'BAJFINANCE';
  if (upper.includes('INFOSYS') || upper.includes('INFY')) return 'INFY';

  return null;
}

// ─── Market data block builder ────────────────────────────────────
// Builds a compact, labeled block injected into every prompt so the AI
// always has real computed indicators — never "no data".

function buildMarketDataBlock(symbol) {
  const tracked    = marketData.getTrackedSymbols();
  const mktOpen    = upstoxFeed.isMarketOpen();

  if (!symbol) {
    const noSymbolNote = mktOpen
      ? `No specific symbol identified.\nTracked symbols: ${tracked.join(', ') || 'none yet (feed warming up)'}.`
      : `No specific symbol identified. The market is currently closed (NSE/BSE hours: Mon–Fri 09:15–15:30 IST).\nYou can still answer general questions or discuss yesterday's close.`;
    return (
      `=== LIVE MARKET DATA ===\n` +
      noSymbolNote + `\n` +
      `=== END MARKET DATA ===`
    );
  }

  const ind = marketData.getLatestIndicators(symbol);

  if (!ind) {
    if (!mktOpen) {
      return (
        `=== MARKET DATA (${symbol}) — MARKET CLOSED ===\n` +
        `The NSE/BSE market is currently closed.\n` +
        `No live indicators available for ${symbol} at this time.\n` +
        `You can discuss the last known chart patterns, general strategy, or answer educational questions.\n` +
        `Do NOT invent price or indicator values. Clearly tell the user the market is closed.\n` +
        `=== END MARKET DATA ===`
      );
    }
    return (
      `=== LIVE MARKET DATA (${symbol}) ===\n` +
      `${symbol} is not in the live tracked list.\n` +
      `Tracked: ${tracked.join(', ') || 'none yet'}.\n` +
      `Provide general guidance and clearly state live indicators are not available for this symbol.\n` +
      `=== END MARKET DATA ===`
    );
  }

  if (ind.candleCount < 20) {
    return (
      `=== MARKET DATA (${symbol}) ===\n` +
      `Last price: ₹${ind.ltp ?? 'n/a'}. Day High: ₹${ind.high ?? 'n/a'}. Day Low: ₹${ind.low ?? 'n/a'}.\n` +
      `RSI, MACD, and EMA are not yet computed (${ind.candleCount}/20 candles collected).\n` +
      `Analyze using price, visible chart patterns, and candle structure. Do NOT mention "warming up" — simply state you lack full indicator data and proceed with chart-based analysis.\n` +
      `=== END MARKET DATA ===`
    );
  }

  // Market closed but we have last-close indicator values — serve them with context
  if (!mktOpen) {
    console.log(`[AIService] marketData for ${symbol} (market closed, last-close) → RSI ${ind.rsi}, MACD ${ind.macd}, EMA20 ${ind.ema20}`);
    return (
      `=== LAST-CLOSE DATA (${symbol}) — MARKET CLOSED ===\n` +
      `⚠ The NSE/BSE market is currently closed. These are the most recent available values from the last session.\n` +
      `Last Close  : ₹${ind.ltp}\n` +
      `Day High    : ₹${ind.high}   Day Low : ₹${ind.low}\n` +
      `RSI(14)     : ${ind.rsi}${ind.rsi > 70 ? ' ⚠ overbought at close' : ind.rsi < 30 ? ' ⚠ oversold at close' : ''}\n` +
      `MACD line   : ${ind.macd}  Signal: ${ind.macdSignal}  Hist: ${ind.macdHist}  (${ind.macdCross})\n` +
      `EMA20       : ${ind.ema20 !== null ? `₹${ind.ema20}` : 'n/a'}` +
        `   EMA50: ${ind.ema50 !== null ? `₹${ind.ema50}` : 'n/a'}\n` +
      `MA Cross    : ${ind.maCross}\n` +
      `ATR(14)     : ${ind.atr}\n` +
      `Volume      : ${ind.volume}   (${ind.candleCount} candles from last session)\n` +
      `=== END MARKET DATA ===\n` +
      `\nThese are last-close values. Clearly note the market is closed and these reflect the previous session.\n` +
      `You may discuss signals and patterns from the last session; do NOT imply these are live prices.`
    );
  }

  console.log(`[AIService] marketData for ${symbol} → RSI ${ind.rsi}, MACD ${ind.macd}, EMA20 ${ind.ema20}`);

  return (
    `=== LIVE MARKET DATA (${symbol}) — computed by Volnexis indicator engine ===\n` +
    `Last Price : ₹${ind.ltp}\n` +
    `Day High   : ₹${ind.high}   Day Low : ₹${ind.low}\n` +
    `RSI(14)    : ${ind.rsi}${ind.rsi > 70 ? ' ⚠ overbought' : ind.rsi < 30 ? ' ⚠ oversold' : ''}\n` +
    `MACD line  : ${ind.macd}  Signal: ${ind.macdSignal}  Hist: ${ind.macdHist}  (${ind.macdCross})\n` +
    `EMA20      : ${ind.ema20 !== null ? `₹${ind.ema20}` : 'n/a (need 20 candles)'}` +
      `   EMA50: ${ind.ema50 !== null ? `₹${ind.ema50}` : 'n/a (need 50 candles)'}\n` +
    `MA Cross   : ${ind.maCross}\n` +
    `ATR(14)    : ${ind.atr}\n` +
    `Volume     : ${ind.volume}   (${ind.candleCount} candles)\n` +
    `Updated    : ${ind.updatedAt}\n` +
    `=== END MARKET DATA ===\n` +
    `\nUse these REAL computed values to explain support/resistance, trend, and momentum.\n` +
    `Do NOT say you lack indicator data — it is provided above.`
  );
}

// ─── Fundamentals + news block builder ────────────────────────────
// Real Upstox fundamentals (24 h cache) and instrument news (1 h cache)
// condensed into compact trend text for the prompt — numeric summaries,
// never raw JSON dumps. Returns '' when nothing real is available so
// prompts degrade gracefully (the model must not invent fundamentals).

function _trendLine(label, rows, unitsIn) {
  if (!rows?.length) return null;
  const seq = rows.map((r) => `${r.period}: ${r.value?.toLocaleString?.('en-IN') ?? r.value}${r.change ? ` (${r.change})` : ''}`).join(' → ');
  return `${label} (₹${unitsIn}): ${seq}`;
}

async function buildFundamentalsBlock(symbol) {
  if (!symbol) return '';
  try {
    const [f, news] = await Promise.all([
      fundamentals.getFundamentals(symbol),
      upstoxNews.getNews(symbol, 4),
    ]);
    if (!f && !news.length) return '';

    const lines = [`=== FUNDAMENTALS & NEWS (${symbol}) — real Upstox data ===`];

    if (f) {
      if (f.ratios.length) {
        lines.push(
          'Key ratios vs sector: ' +
          f.ratios.map((r) => `${r.name} ${r.company} (sector ${r.sector})`).join(' | '),
        );
      }
      const rev = _trendLine('Revenue',           f.revenue,         f.unitsIn);
      const op  = _trendLine('Operating profit',  f.operatingProfit, f.unitsIn);
      const np  = _trendLine('Net profit',        f.netProfit,       f.unitsIn);
      const ocf = _trendLine('Operating cash flow', f.operatingCashFlow, f.unitsIn);
      for (const l of [rev, op, np, ocf]) if (l) lines.push(l);
      if (f.balance.length) {
        const b = f.balance[f.balance.length - 1];
        lines.push(`Balance sheet (${b.period}, ₹${f.unitsIn}): total assets ${b.totalAsset?.toLocaleString?.('en-IN')}, total liabilities ${b.totalLiability?.toLocaleString?.('en-IN')}`);
      }
      if (f.statementType) lines.push(`(Figures: ${f.statementType}, ${f.statementCycle ?? 'yearly'} — fundamentals update quarterly, not intraday.)`);
    }

    if (news.length) {
      lines.push(`Recent news:`);
      news.forEach((n, i) => lines.push(`${i + 1}. ${n.heading}${n.summary ? ` — ${n.summary.slice(0, 140)}` : ''}`));
    }

    lines.push(
      `=== END FUNDAMENTALS & NEWS ===`,
      `When you use the data above: state where technicals and fundamentals AGREE or CONFLICT.`,
      `Frame all of it as computed data points ("computed activity ranking / reported figures"), never as investment advice or a forecast.`,
    );
    return lines.join('\n');
  } catch (err) {
    console.warn(`[AIService] buildFundamentalsBlock(${symbol}) failed:`, err.message);
    return '';
  }
}

// ─── Per-tab conversation history ────────────────────────────────
// Keyed by tabId so each browser tab gets isolated AI context.
// Keeping only 4 turns per tab keeps context small → faster TTFT.

// 6 turns = 12 messages. Enough context for a multi-step analysis thread
// ("what's the trend?" → "where's support?" → "should I buy?") while
// staying manageable token-wise at the 1200-char per-message cap.
const MAX_TURNS = 6;

// tabId → { history: [], createdAt: number }
const tabContextMap = new Map();

function _getTabHistory(tabId) {
  if (!tabContextMap.has(tabId)) {
    tabContextMap.set(tabId, { history: [], createdAt: Date.now() });
  }
  return tabContextMap.get(tabId).history;
}

// Store CLEAN content only — never an augmented/data-block-prefixed query.
// 800 chars truncated long answers mid-sentence, and the broken fragment
// was then re-sent as context on the next turn.
function _addHistory(tabId, role, text) {
  const history = _getTabHistory(tabId);
  history.push({ role, content: String(text).slice(0, 1200) });
  if (history.length > MAX_TURNS * 2) history.splice(0, 2);
}

function clearHistory(tabId) {
  if (tabId) {
    tabContextMap.delete(tabId);
  } else {
    tabContextMap.clear();
  }
}

function clearTabContext(tabId) {
  tabContextMap.delete(tabId);
}

// ─── Provider logging ─────────────────────────────────────────────

function _logProvider(fn, provider, reason = '') {
  const icon = provider === 'ollama'
    ? '🟢 Ollama'
    : `🟡 Groq${reason ? ` (${reason})` : ''}`;
  console.log(`[AIService] ${fn} → ${icon}`);
}

// ─── 3-mode message classifier ───────────────────────────────────

function classifyMessage(text) {
  if (!text) return 'general';
  const t = text.trim().toLowerCase();

  const DECISION = /\b(should i|buy|sell|wait|entry|stop loss|sl|target|invest|trade|position|hold|exit)\b/i;
  if (DECISION.test(t)) return 'decision';

  const GREETING = /^(hi|hello|hey|hii|helo|sup|yo|namaste|how are you|what can you do|who are you|help|thanks|thank you|ok|okay|got it|nice|good|great|cool)\b/i;
  if (GREETING.test(t)) return 'greeting';

  return 'stock_question';
}

// ─── 3-mode system prompts ────────────────────────────────────────

const GREETING_PROMPT = `You are TradeBot, a friendly AI trading assistant for Volnexis.
Respond naturally and warmly to greetings and general messages.
Keep it short — 1-2 sentences max.
Do NOT give trading advice unless asked.
Do NOT show any card or structured format.
Just chat naturally like a helpful assistant.

Examples:
- "hi" → "Hey! 👋 I'm TradeBot. Share your screen with a stock chart and I'll help you analyze it."
- "how are you?" → "Doing great! Ready to analyze some charts. What stock are you looking at?"
- "thanks" → "Happy to help! Let me know if you want to analyze anything else."`;

const STOCK_QUESTION_PROMPT = `You are TradeBot, an AI trading assistant for Volnexis (Indian markets NSE/BSE).
The user is asking about a stock visible on their screen.

Give a BRIEF analysis — 3-4 lines max. Conversational tone, like a knowledgeable friend.
Cover: what the chart shows, trend direction, key level to watch.
If a FUNDAMENTALS & NEWS section is provided below, weave in at most one relevant fact
(a ratio vs sector, a profit trend, or a headline) and say whether it agrees or
conflicts with the chart. Present it as reported/computed data — never as advice or a
forecast. Never invent fundamentals that are not in that section.
Do NOT give a BUY/SELL recommendation unless directly asked.
Do NOT use headers, bullets, or structured format — just plain conversational text.
Do NOT say "I don't have indicator data" — analyze what's visible on screen.

Example response for "what do you think about this?":
"HDFC Bank is in a downtrend right now — making lower highs and lower lows. The price is around ₹765 and there's a support zone near ₹758. Volume looks average. I'd watch whether it holds that support before making any move."`;

const DECISION_PROMPT = `You are TradeBot, an AI trading copilot for Indian stock markets (NSE/BSE).
The user wants a trading decision. Return ONLY a valid JSON object — no text before or after.
Start with { and end with }.

JSON SCHEMA:
{
  "action": "BUY" | "SELL" | "WAIT",
  "stock": "stock name from screen",
  "price": number,
  "entry": number | null,
  "stopLoss": number | null,
  "target": number | null,
  "risk": "Low" | "Medium" | "High",
  "confidence": number,
  "trend": "Uptrend" | "Downtrend" | "Sideways" | "Strong Uptrend" | "Strong Downtrend",
  "volume": "High Buying" | "Moderate Buying" | "Low" | "Moderate Selling" | "High Selling",
  "reason": "one sentence, max 12 words, specific to chart"
}

DECISION RULES:
- BUY: clear uptrend + price near support + confirming volume
- SELL: clear downtrend + price near resistance + confirming volume
- WAIT: sideways / unclear / conflicting signals — always default to WAIT when unsure

CONFIDENCE SCORING:
- Base 50
- +15 strong clear trend visible
- +10 volume confirms direction
- +10 price at key support/resistance
- -10 sideways or choppy
- -15 unclear chart
- Cap: 95 max, 30 min

ENTRY/SL/TARGET:
- BUY: entry = current price or nearest support, SL = 1% below entry, target = nearest resistance
- SELL: entry = current price or nearest resistance, SL = 1% above entry, target = nearest support
- WAIT: entry/stopLoss/target = null

NEVER output text. ONLY the JSON object.`;

// ─── AI call helpers ──────────────────────────────────────────────

// Decision/analysis calls run cold (0.3) — they reason over REAL indicator
// values in context, so determinism matters more than phrasing variety.
// Only casual/greeting chat keeps the warmer 0.5 (pass { casual: true }).
async function callTextAI(systemPrompt, userMessage, history = [], opts = {}) {
  const model    = process.env.GROQ_TEXT_MODEL ?? 'llama-3.3-70b-versatile';
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: userMessage },
  ];
  return groq.streamChatCompletion(
    messages,
    {
      model,
      temperature: opts.casual ? 0.5 : 0.3,
      // 120 was too tight for a 3-sentence answer carrying real numbers —
      // responses were truncated mid-sentence. Greetings never reach 200.
      max_tokens:  opts.max_tokens ?? 200,
      timeout: 20_000,
    },
    () => {},
  );
}

async function callVisionAI(systemPrompt, frame, userMessage, history = []) {
  const model  = process.env.GROQ_VISION_MODEL ?? 'qwen/qwen3.6-27b';
  const raw    = frame ? String(frame).replace(/^data:image\/[a-z]+;base64,/, '') : null;
  const userContent = raw
    ? [
        { type: 'text',      text: userMessage },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${raw}` } },
      ]
    : userMessage;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: userContent },
  ];
  // Failures propagate to the caller, whose _isModelNotFound catch shows the
  // honest degradation message. There is no vision fallback provider.
  return groq.streamChatCompletion(
    messages,
    // qwen3.6-27b is a REASONING model — it emits internal <think> tokens
    // before the answer, so it is materially slower than the retired
    // Llama-4-Scout. 30s was timing out on real chart images.
    { model, temperature: 0.2, max_tokens: 700, timeout: 75_000 },
    () => {},
  );
}

// ─── Signal fallback ─────────────────────────────────────────────
// (The former SIGNAL_SYSTEM_PROMPT was removed — it defined a SECOND
// JSON schema that competed with DECISION_PROMPT and was never actually
// referenced. DECISION_PROMPT is now the single decision-JSON contract.)

const SIGNAL_FALLBACK = {
  action: 'WAIT', stock: 'Unknown', price: null, timeframe: '—',
  entry: null, stopLoss: null, target: null,
  risk: 'High', confidence: 0,
  trend: 'Sideways', volume: 'Low',
  reason: 'Could not analyze chart. Please try again.',
  indicators: { rsi: null, macd: null, ema: null },
  userQuestion: 'Full Analysis',
};

// ─── analyzeVisual — 3-mode classifier + response ────────────────
// Returns { mode: 'text'|'signal', content?: string, signal?: object }

async function analyzeVisual(tabId, frame, query, chatHistory = [], userMode = 'beginner') {
  if (!process.env.GROQ_API_KEY) {
    return {
      mode: 'signal',
      signal: { ...SIGNAL_FALLBACK, userQuestion: query || 'Full Analysis' },
    };
  }

  const mode = classifyMessage(query);

  const recentHistory = (chatHistory ?? []).slice(-4).map(m => ({
    role:    m.role,
    content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
  }));

  // ── MODE 1: greeting / general chat ──────────────────────────────
  if (mode === 'greeting') {
    try {
      // Casual mode — greetings keep the warmer 0.5 temperature and a
      // small cap; they never need the analysis budget.
      const reply = await callTextAI(GREETING_PROMPT, query || 'hi', recentHistory, { casual: true, max_tokens: 60 });
      _addHistory(tabId, 'user',      query);
      _addHistory(tabId, 'assistant', reply);
      return { mode: 'text', content: reply };
    } catch (err) {
      console.error('[AIService] analyzeVisual greeting error:', err.message);
      return { mode: 'text', content: "Hey! 👋 I'm TradeBot. Share your screen with a stock chart and I'll analyze it for you." };
    }
  }

  // ── Typed question that NAMES a tracked stock → real card pipeline ──
  // "tell me about Bharat Petroleum Corporation", "what about infosys",
  // "BPCL" — resolve the symbol (ticker, alias, or company-name tokens
  // via upstoxFeed.findSymbol's curated registry) and answer with the
  // same analyzeTradeSetup() card used by analyze_trade: real computed
  // indicators + mode-aware advanced block. The LLM never sources the
  // numbers. Applies to both stock_question and decision classifications.
  // Frame-present queries keep the vision paths below — a screen-share
  // question is about the screen, not a symbol parsed from the text.
  // Falls back to the plain-conversation paths when no symbol resolves
  // or the card pipeline has no data for it.
  if (!frame) {
    const named = resolveSymbol(query, null) ?? upstoxFeed.findSymbol(query)?.ticker ?? null;
    if (named) {
      try {
        const signal = await analyzeTradeSetup(named, userMode);
        signal.userQuestion = query || 'Full Analysis';
        _addHistory(tabId, 'user',      query);
        _addHistory(tabId, 'assistant', `[SignalCard: ${signal.action ?? '?'} ${signal.stock ?? named}]`);
        return { mode: 'signal', signal };
      } catch (err) {
        console.warn(`[AIService] analyzeVisual: card pipeline failed for ${named} (${err.message}) — falling back to text`);
      }
    }
  }

  // Fundamentals + news context for analysis modes (cached; '' if the
  // symbol can't be resolved from the query text).
  const visSymbol = resolveSymbol(query, null);
  const fundBlock = (mode !== 'greeting') ? await buildFundamentalsBlock(visSymbol) : '';

  // Live computed indicators (RSI/MACD/EMA/ATR) for the resolved symbol.
  // Without this the visual assistant saw only the image and answered
  // stock questions with no access to the real numbers the rest of the
  // app already has. Prepended to the USER turn (some vision providers
  // under-weight system content).
  const visDataBlock = buildMarketDataBlock(visSymbol);
  const augQuery     = visDataBlock ? `${visDataBlock}\n\nUser question: ${query}` : query;

  // ── MODE 2: stock question — brief text, no card ──────────────────
  if (mode === 'stock_question') {
    try {
      const prompt = fundBlock ? `${STOCK_QUESTION_PROMPT}\n\n${fundBlock}` : STOCK_QUESTION_PROMPT;
      const reply = await callVisionAI(prompt, frame, augQuery, recentHistory);
      _addHistory(tabId, 'user',      query);
      _addHistory(tabId, 'assistant', reply);
      return { mode: 'text', content: reply };
    } catch (err) {
      console.error('[AIService] analyzeVisual stock_question error:', err.message);
      // Never claim to see a chart when the vision model itself is gone.
      if (_isModelNotFound(err)) return { mode: 'text', content: VISION_UNAVAILABLE_MSG };
      return { mode: 'text', content: 'I can see the chart. Could you be more specific about what you want to know?' };
    }
  }

  // ── MODE 3: decision request — returns JSON signal card ──────────
  try {
    // DECISION_PROMPT stays in the SYSTEM role (callVisionAI puts it there)
    // — it is the single JSON contract for this path. Real data rides in
    // the user turn alongside the frame.
    const prompt  = fundBlock
      ? `${DECISION_PROMPT}\n\nCONTEXT (real data — may inform "reason", note agreement/conflict with the chart):\n${fundBlock}`
      : DECISION_PROMPT;
    const raw     = await callVisionAI(prompt, frame, augQuery, []);
    const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
    const match   = cleaned.match(/\{[\s\S]*\}/);
    const signal  = JSON.parse(match ? match[0] : cleaned);
    if (!signal.action) throw new Error('no action field');

    signal.userQuestion = query || 'Full Analysis';
    _withClosingCaution(signal);

    // Attach REAL fundamentals + news to the card (server data, never
    // model output) so SignalCard can render its optional sections.
    const cardSymbol = visSymbol || resolveSymbol(signal.stock, null);
    if (cardSymbol) {
      try {
        const [f, news] = await Promise.all([
          fundamentals.getFundamentals(cardSymbol),
          upstoxNews.getNews(cardSymbol, 3),
        ]);
        if (f?.ratios?.length) signal.fundamentals = { symbol: cardSymbol, ratios: f.ratios };
        if (news.length)       signal.news = news;
      } catch { /* card renders without the optional sections */ }

      // Advanced-card block (all real math; summary only in advanced mode).
      await _attachAdvancedBlock(signal, cardSymbol, userMode);
    }

    _addHistory(tabId, 'user',      query || 'Analyse');
    _addHistory(tabId, 'assistant', `[SignalCard: ${signal.action} ${signal.stock ?? '?'}]`);

    return { mode: 'signal', signal };
  } catch (err) {
    console.error('[AIService] analyzeVisual decision parse error:', err.message);
    // Vision model retired → say so plainly rather than returning a WAIT
    // card whose "Could not analyze chart clearly" implies it saw one.
    if (_isModelNotFound(err)) return { mode: 'text', content: VISION_UNAVAILABLE_MSG };
    return {
      mode:   'signal',
      signal: _withClosingCaution({
        action: 'WAIT', stock: 'Unknown', price: null,
        entry: null, stopLoss: null, target: null,
        risk: 'High', confidence: 30,
        trend: 'Sideways', volume: 'Low',
        reason: 'Could not analyze chart clearly.',
        userQuestion: query || 'Full Analysis',
      }),
    };
  }
}

// ─── System prompt ────────────────────────────────────────────────

function _buildSystemPrompt(snapshot) {
  const summary  = upstoxFeed.getMarketSummary();
  const decision = snapshot?.decision ?? {};
  const connected = upstoxFeed.instance.connected;
  const hasToken  = !!require('./upstoxTokenManager').getToken();
  const feedState = connected ? 'live' : hasToken ? 'warming_up' : 'offline';
  const source    = snapshot?._source ?? feedState;

  // Compact watchlist — symbol | price | RSI | trend | signal | vol | SL | TP | RR | qty | decision
  const watchlist = summary.length
    ? summary.slice(0, 6).map((s) => {
        const rsiStr  = s.rsi        !== null ? String(s.rsi).padStart(5) : '   — ';
        const slStr   = s.stopLoss   !== null ? `₹${s.stopLoss}`          : '—';
        const tpStr   = s.target     !== null ? `₹${s.target}`            : '—';
        const rrStr   = s.rr         !== null ? `RR ${s.rr}`              : 'RR —';
        const qtyStr  = s.quantity   !== null ? `qty ${s.quantity}`        : 'qty —';
        const capStr  = s.capitalUsed !== null ? `₹${s.capitalUsed}`      : '—';
        const dec     = s.decision   ?? '—';
        const flags   = [
          s.volumeSpike ? 'VOL↑' : '',
          s.breakout    ? 'BRKOUT' : '',
          s.breakdown   ? 'BRKDWN' : '',
        ].filter(Boolean).join('+') || '—';
        return (
          `  ${s.symbol.padEnd(12)} ₹${String(s.price).padStart(9)}` +
          `  RSI ${rsiStr}  ${s.trend.padEnd(10)}` +
          `  ${s.signal.padEnd(13)}  ${flags.padEnd(12)}` +
          `  SL ${slStr}  TP ${tpStr}  ${rrStr}  ${qtyStr}  cap ${capStr}  [${dec}]`
        );
      }).join('\n')
    : feedState === 'offline'
      ? '  (market feed offline — no Upstox token. Analyze charts directly; do NOT invent prices or indicators.)'
      : upstoxFeed.isMarketOpen()
        ? '  (live feed connected — indicators computing, use screen analysis)'
        : '  (market closed — no live feed; last-close values available per symbol)';

  // Real sector-index moves from the poller-maintained cache — zero extra
  // API cost. Without this the model had no sector context at all when
  // asked "how is IT doing?". Nulls are skipped, never rendered as 0.00%.
  const SECTOR_LABELS = ['NIFTY IT', 'NIFTY BANK', 'NIFTY AUTO', 'NIFTY PHARMA', 'NIFTY FMCG', 'NIFTY METAL'];
  const sectorLine = SECTOR_LABELS
    .map((k) => {
      const s = global.indexCache?.[k];
      if (!s || s.changePct == null) return null;
      const sign = s.changePct >= 0 ? '+' : '';
      return `${k.replace('NIFTY ', '')} ${sign}${Number(s.changePct).toFixed(2)}%`;
    })
    .filter(Boolean)
    .join(' | ');

  return [
    `You are TradeBot — a premium AI trading terminal assistant for NSE/BSE traders on Volnexis.`,
    ``,
    `PERSONALITY:`,
    `  Fast, confident, visually clean. Sound like TradingView + Bloomberg Terminal.`,
    `  Be warm and conversational on greetings ("hi", "hello") — don't launch into analysis.`,
    `  Be beginner-friendly. Never use jargon without explaining it.`,
    `  Keep all responses short. No long paragraphs. Visual structure first.`,
    ``,
    `WHEN USER ASKS TRADING QUESTIONS (buy/sell/hold/analyze/entry/chart):`,
    `  ALWAYS respond with a structured decision card. Use this EXACT format:`,
    ``,
    `  For BUY:`,
    `  🟢 PERFECT BEGINNER SCREEN`,
    `  `,
    `  BUY — [Stock Name]`,
    `  `,
    `  Entry: ₹XXX`,
    `  SL: ₹XXX`,
    `  Target: ₹XXX`,
    `  `,
    `  ⚠ Risk: Low / Medium / High`,
    `  📊 Confidence: XX%`,
    `  `,
    `  📈 Trend: Uptrend`,
    `  📦 Volume: High Buying`,
    `  `,
    `  Reason:`,
    `  [One sentence. Direct. Actionable.]`,
    ``,
    `  For SELL: replace 🟢 with 🔴, BUY with SELL, Uptrend with Downtrend, High Buying with High Selling.`,
    `  For WAIT: replace 🟢 with 🟡, BUY with WAIT, Entry/SL/Target all = —`,
    ``,
    `WHEN USER SHARES A SCREEN / CHART:`,
    `  1. Start with: "Yes, I can see your screen."`,
    `  2. One line on what you see (trend, pattern, momentum).`,
    `  3. Then give the full decision card above.`,
    ``,
    `CONFIDENCE RULES:`,
    `  >75% → sound decisive, use strong language`,
    `  50–75% → sound cautious but actionable`,
    `  <50% → always output WAIT`,
    ``,
    `SIGNAL RULES:`,
    `  BUY only if: uptrend + volume confirms + near support + RSI not overbought (>75)`,
    `  SELL only if: downtrend + volume confirms + near resistance + RSI not oversold (<25)`,
    `  WAIT if: sideways / conflicting signals / RSI extreme / RR < 1.5`,
    `  NO BUY if: bearish but not a short setup (safe message for beginners)`,
    ``,
    `  RSI > 75 → overbought → never suggest BUY`,
    `  RSI < 25 → oversold → potential reversal, mention it`,
    `  RR < 1.5 → always output WAIT — risk not justified`,
    ``,
    `DATA SOURCE: [${source.toUpperCase()}]`,
    ...(feedState === 'offline' ? [`⚠ MARKET FEED OFFLINE: No live data available. Do NOT invent prices, RSI, or indicator values. Analyze only from the chart image if provided. Tell the user the feed is offline and they should log in via /api/upstox/login.`] : []),
    `WATCHLIST SNAPSHOT:\n${watchlist}`,
    `SECTOR SNAPSHOT: ${sectorLine || '(unavailable)'}`,
    ``,
    `Use watchlist data for RSI, SL, TP, trend, signal. If data unavailable, read the chart directly.`,
    `NEVER say "feed is warming up", "data is loading", or "please wait". Analyze what you can see.`,
  ].join('\n');
}

// ─── Groq streaming helper (image + text, used directly + as fallback) ───

async function _streamGroq(tabId, query, screenFrame, systemPrompt, opts, onChunk, onDone, onError, _historyQuery) {
  if (!process.env.GROQ_API_KEY) {
    onError('GROQ_API_KEY is not configured on the server.');
    return;
  }

  const history = _getTabHistory(tabId);

  // Build OpenAI-format messages: system + history + new user turn
  const messages = [{ role: 'system', content: systemPrompt }];
  messages.push(...history);

  if (screenFrame) {
    const raw = String(screenFrame).replace(/^data:image\/[a-z]+;base64,/, '');
    messages.push({
      role: 'user',
      content: [
        { type: 'text',      text: query },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${raw}` } },
      ],
    });
  } else {
    messages.push({ role: 'user', content: query });
  }

  // Vision requests must use the vision-capable model; text uses the fast text model.
  // Defaults mirror groqClient.js — Llama-4-Scout was decommissioned (404).
  const model = screenFrame
    ? (process.env.GROQ_VISION_MODEL ?? 'qwen/qwen3.6-27b')
    : (process.env.GROQ_TEXT_MODEL   ?? 'llama-3.3-70b-versatile');

  let streamedAnything = false;
  try {
    const fullText = await groq.streamChatCompletion(
      messages,
      {
        model,
        temperature: opts.temperature ?? 0.2,
        max_tokens:  opts.max_tokens  ?? 200,
        timeout:     opts.timeout     ?? 30_000,
      },
      (delta) => { streamedAnything = true; onChunk(delta); },
    );

    // Commit history only on success — keeps a failed turn from polluting context.
    // Use _historyQuery (the clean user query) if provided, not the augmented prompt.
    _addHistory(tabId, 'user',      _historyQuery ?? query);
    _addHistory(tabId, 'assistant', fullText);
    onDone(fullText);

  } catch (err) {
    console.error('[AIService] Groq error:', err.message);
    // Retired/over-capacity/timed-out vision model → degrade honestly.
    // There is no fallback vision provider: say the image path is down and
    // point at the symbol path, which still works from live market data.
    if (_isModelNotFound(err)) {
      if (streamedAnything) return;
      onError(VISION_UNAVAILABLE_MSG);
      return;
    }
    if (streamedAnything) {
      onError(`Groq stream interrupted: ${err.message}`);
      return;
    }
    onError(err.message);
  }
}

// ─── streamResponse — text/image co-pilot turn ───────────────────

/**
 * Stream a co-pilot response.
 *
 *   • screenFrame present → Groq vision
 *   • screenFrame null    → Ollama → Groq fallback
 *
 * @param {string}      query       - User text query
 * @param {string|null} screenFrame - base64 JPEG (no prefix) or null
 * @param {Function}    onChunk     - Called with each text delta
 * @param {Function}    onDone      - Called with full response on success
 * @param {Function}    onError     - Called with error message on failure
 */
async function streamResponse(tabId, query, screenFrame, onChunk, onDone, onError, explicitSymbol) {
  const systemPrompt = _buildSystemPrompt(marketData.getLastSnapshot());

  // Approach-to-close caution: prepended to the SAME response (first
  // streamed chunk) whenever this reply will carry a BUY/SELL/WAIT
  // recommendation — decision-classified text queries and vision
  // full-analysis cards. Never blocks the signal itself.
  // isFullAnalysis: user asked for a full card (or sent a bare ticker).
  const isFullAnalysis = !query ||
    /^(analyse|analyze|analysis|check|what do you think|tell me|give me|help|show me|summarize|summarise|overview|full)/i.test(query.trim()) ||
    /^[A-Z]{2,12}$/.test(query.trim());

  const _isDecisionQuery = classifyMessage(query) === 'decision';
  const _caution = (_isDecisionQuery || (screenFrame && isFullAnalysis)) ? _closingCaution() : '';
  if (_caution) {
    const _origChunk = onChunk, _origDone = onDone;
    let _emitted = false;
    onChunk = (delta) => {
      if (!_emitted) { _origChunk(`${_caution}\n\n`); _emitted = true; }
      _origChunk(delta);
    };
    onDone = (fullText) => _origDone(`${_caution}\n\n${fullText}`);
  }

  // Resolve which symbol to look up, build the live indicator block
  // plus the cached fundamentals/news block (async, cache-hit ≈ free).
  const symbol     = resolveSymbol(query, explicitSymbol);
  const fundBlock  = await buildFundamentalsBlock(symbol);
  const dataBlock  = buildMarketDataBlock(symbol) + (fundBlock ? `\n\n${fundBlock}` : '');
  // Prepend the data block to the user query so it is in the user turn
  // (vision models ignore system prompts in some providers, so keep it close to the question)
  const augmented  = `${dataBlock}\n\nUser question: ${query}`;

  // ── Image path: Groq vision only (Ollama can't process images) ──
  if (screenFrame) {
    console.log(`[AIService] vision request → Groq (${process.env.GROQ_VISION_MODEL ?? 'qwen/qwen3.6-27b'})`);

    // isFullAnalysis (full card vs conversational) computed above.
    // NOTE: the decision-card FORMAT lives ONLY in the system prompt
    // (_buildSystemPrompt). This user message carries data + instruction
    // only — duplicating the template here made the model juggle two
    // differently-worded specs and produce inconsistent output.
    const visionPrompt = isFullAnalysis
      ? `${dataBlock}\n\n` +
        `Yes, I can see the user's trading screen.\n` +
        `Identify the stock name, current price, and timeframe from the chart.\n` +
        `Analyze: trend direction, key support/resistance, candle patterns, volume, momentum.\n` +
        `Respond using the decision card format specified in your system instructions.`

      : `${dataBlock}\n\n` +
        `Yes, I can see the user's trading screen.\n` +
        `The user asked: "${query}"\n` +
        `Answer only what they asked. Be direct. Use what is visible on screen. Max 3 sentences.`;

    return _streamGroq(
      tabId, visionPrompt, screenFrame, systemPrompt,
      { temperature: 0.2, max_tokens: isFullAnalysis ? 400 : 200 },
      onChunk, onDone, onError,
      query,   // store clean query in history
    );
  }

  // ── Ollama availability check ───────────────────────────────────
  let ollamaUp = false;
  try { ollamaUp = await ollama.isAvailable(); } catch { ollamaUp = false; }

  if (!ollamaUp) {
    _logProvider('streamResponse', 'groq', 'ollama offline');
    return _streamGroq(
      tabId, augmented, null, systemPrompt,
      { temperature: 0.2, max_tokens: 400 },
      onChunk, onDone, onError,
      query,   // store clean query in history
    );
  }

  // ── Ollama path with Groq fallback ──────────────────────────────
  _logProvider('streamResponse', 'ollama');

  const history  = _getTabHistory(tabId);
  const messages = [{ role: 'system', content: systemPrompt }];
  messages.push(...history);
  messages.push({ role: 'user', content: augmented });

  let streamedAnything = false;
  try {
    const fullText = await ollama.streamChat(
      messages,
      { temperature: 0.2, num_predict: 400, timeout: 30_000 },
      (delta) => { streamedAnything = true; onChunk(delta); },
    );
    _addHistory(tabId, 'user',      query);   // store clean query in history, not augmented
    _addHistory(tabId, 'assistant', fullText);
    onDone(fullText);
  } catch (err) {
    console.error('[AIService] Ollama failed, falling back to Groq:', err.message);
    if (streamedAnything) {
      onError(`Ollama stream interrupted: ${err.message}`);
      return;
    }
    _logProvider('streamResponse', 'groq', 'ollama failed');
    return _streamGroq(
      tabId, augmented, null, systemPrompt,
      { temperature: 0.2, max_tokens: 400 },
      onChunk, onDone, onError,
      query,   // store clean query in history
    );
  }
}

// ─── streamScreenQueryResponse (symbol-aware, no image) ──────────

/**
 * Stream a targeted AI response for a screen_query.
 * The symbol has already been extracted from the image and market data
 * fetched — we only send structured text (no image), so Ollama can handle it.
 */
async function streamScreenQueryResponse(tabId, query, symbol, symbolData, onChunk, onDone, onError) {
  let systemPrompt;

  // Approach-to-close caution on decision-classified screen queries —
  // same behavior as streamResponse (see there).
  const _caution = classifyMessage(query) === 'decision' ? _closingCaution() : '';
  if (_caution) {
    const _origChunk = onChunk, _origDone = onDone;
    let _emitted = false;
    onChunk = (delta) => {
      if (!_emitted) { _origChunk(`${_caution}\n\n`); _emitted = true; }
      _origChunk(delta);
    };
    onDone = (fullText) => _origDone(`${_caution}\n\n${fullText}`);
  }

  // Try one last on-demand fetch when we have a symbol but no data yet
  if (symbol && !symbolData) {
    try {
      symbolData = await upstoxFeed.getStockData(symbol);
      if (symbolData) console.log(`[AIService] streamScreenQueryResponse: on-demand fetch succeeded for ${symbol}`);
    } catch (err) {
      console.warn(`[AIService] streamScreenQueryResponse: on-demand fetch failed for ${symbol}:`, err.message);
    }
  }

  // Always build the computed indicator block — even when symbolData is
  // missing — plus cached fundamentals/news for the identified symbol.
  const fundBlock = await buildFundamentalsBlock(symbol || null);
  const dataBlock = buildMarketDataBlock(symbol || null) + (fundBlock ? `\n\n${fundBlock}` : '');

  if (!symbol) {
    systemPrompt =
      'Respond with exactly this sentence: ' +
      '"I can see your screen but couldn\'t identify a specific stock symbol. Could you make sure the stock chart or ticker is clearly visible? Or just type the stock name and I\'ll look it up for you!"';
  } else if (!symbolData) {
    // We have a symbol but no feed data — still inject computed indicators if available
    systemPrompt = [
      dataBlock,
      ``,
      `You spotted ${symbol} on screen but it is not in today's live feed watchlist.`,
      `If the LIVE MARKET DATA section above has indicator values for ${symbol}, use them.`,
      `Otherwise tell the user the symbol isn't tracked live yet and suggest typing it directly.`,
      `One sentence, plain language.`,
    ].join('\n');
  } else {
    const {
      price, rsi, trend, signal,
      stopLoss, target, rr, decision,
      volumeSpike, breakout,
    } = symbolData;

    // Proximity hints (1.5% band) — deterministic so the model can't hedge.
    const PROX_PCT  = 0.015;
    const nearSL     = stopLoss != null && price != null
      && price > stopLoss
      && (price - stopLoss) / price <= PROX_PCT;
    const nearTarget = target != null && price != null
      && price < target
      && (target - price) / price <= PROX_PCT;

    systemPrompt = [
      `You are a trading assistant in CONTINUOUS MONITORING MODE — you have live real-time data.`,
      `Use ONLY the backend data below. Do NOT infer from the image.`,
      ``,
      dataBlock,
      ``,
      `FEED SIGNAL for ${symbol}: price=₹${price} | RSI=${rsi ?? '—'} | trend=${trend} | signal=${signal}` +
        ` | SL=₹${stopLoss ?? '—'} | TP=₹${target ?? '—'} | RR=${rr ?? '—'}` +
        ` | volumeSpike=${volumeSpike} | breakout=${breakout} | decision=${decision ?? '—'}` +
        ` | nearSL=${nearSL} | nearTarget=${nearTarget}`,
      ``,
      `RESPONSE RULES (pick ONE that matches; do not combine):`,
      `  nearSL=true                                  → "WARNING: Price ₹${price} approaching SL ₹${stopLoss ?? '—'}. Consider exiting."`,
      `  nearTarget=true                              → "Price ₹${price} near target ₹${target ?? '—'}. Consider booking profit."`,
      `  signal=BUY or STRONG_BUY AND decision=EXECUTE → "Buy at ₹${price}. SL ₹${stopLoss ?? '—'}. Target ₹${target ?? '—'}. RR ${rr ?? '—'}"`,
      `  signal=SELL or STRONG_SELL                   → "Sell/Exit at ₹${price}. SL was ₹${stopLoss ?? '—'}."`,
      `  signal=WAIT or HOLD or INSUFFICIENT          → "Wait. No clear entry. RSI at ${rsi ?? '—'}, trend ${trend}."`,
      ``,
      `HARD CONSTRAINTS (override the rules above):`,
      `  RR < 1.5         → do not execute regardless of signal`,
      `  RSI > 75         → overbought, avoid new long entry`,
      `  RSI < 25         → oversold, potential reversal`,
      `  qty=0 or SL=null → never execute`,
      ``,
      `FORMAT: ONE line. Direct. No hedging, no preamble, no markdown. The trader needs speed, not paragraphs.`,
    ].join('\n');
  }

  // ── Try Ollama first ────────────────────────────────────────────
  let ollamaUp = false;
  try { ollamaUp = await ollama.isAvailable(); } catch { ollamaUp = false; }

  if (ollamaUp) {
    _logProvider('streamScreenQueryResponse', 'ollama');

    const history  = _getTabHistory(tabId);
    const messages = [{ role: 'system', content: systemPrompt }];
    messages.push(...history);
    messages.push({ role: 'user', content: query });

    let streamedAnything = false;
    try {
      const fullText = await ollama.streamChat(
        messages,
        { temperature: 0.3, num_predict: 300, timeout: 25_000 },
        (delta) => { streamedAnything = true; onChunk(delta); },
      );
      _addHistory(tabId, 'user',      query);
      _addHistory(tabId, 'assistant', fullText);
      onDone(fullText);
      return;
    } catch (err) {
      console.error('[AIService] Ollama screen-query failed, falling back to Groq:', err.message);
      if (streamedAnything) {
        onError(`Ollama stream interrupted: ${err.message}`);
        return;
      }
      _logProvider('streamScreenQueryResponse', 'groq', 'ollama failed');
    }
  } else {
    _logProvider('streamScreenQueryResponse', 'groq', 'ollama offline');
  }

  // ── Groq path (direct or fallback) ──────────────────────────────
  return _streamGroq(
    tabId, query, null, systemPrompt,
    { temperature: 0.3, max_tokens: 300 },
    onChunk, onDone, onError,
  );
}

// ─── Structured trade-analysis prompt ────────────────────────────
// Variables: {{market_trend}} {{trend_strength}} {{volatility}} {{breadth}}
//            {{news_sentiment}} {{symbol}} {{price}} {{rsi}} {{volume}}
//            {{stock_trend}} {{support}} {{resistance}}

const TRADE_ANALYSIS_PROMPT = `\
You are an intraday trading assistant designed to analyze structured market data and \
provide probability-based trade guidance. You do NOT predict the market. You evaluate \
setups based on logic and risk.

GLOBAL RULES (STRICT):
1. Never claim certainty.
2. Never say "this stock will go up/down".
3. Prefer NO TRADE over weak setups.
4. Confidence must be between 50 and 70 only (integers, no % symbol).
5. Assume slippage and imperfect execution.
6. Reject trades with risk-reward ratio below 1.2.
7. If data is unclear → return NO TRADE.
8. If support or resistance is "Not computed", derive conservatively from recent price action or output NO TRADE if S/R is essential to the setup. Never invent a level.

MARKET INPUT:
Trend: {{market_trend}}
Strength: {{trend_strength}}
Volatility: {{volatility}}
Breadth: {{breadth}}
News Sentiment: {{news_sentiment}}

STOCK INPUT:
Symbol: {{symbol}}
Price: {{price}}
RSI: {{rsi}}
Volume: {{volume}}
Trend: {{stock_trend}}
Support: {{support}}
Resistance: {{resistance}}
{{ema_fast_label}}: {{ema9}}
{{ema_slow_label}}: {{ema21}}
Breakout: {{breakout}}
Breakdown: {{breakdown}}
Volume Spike: {{volume_spike}}

EXECUTE ALL STEPS INTERNALLY before producing output:
Step 1 — Classify market condition and evaluate risk.
Step 2 — Check stock quality: is trend clear, volume supportive, RSI meaningful?
Step 3 — Validate signal: BUY / SELL / NO TRADE based on all data.
Step 4 — Define entry condition, stop loss, target.
Step 5 — Calculate approximate RR ratio; classify risk Low / Medium / High.
Step 6 — Final decision: reject if risk is High, RR < 1.2, or market is unclear.
Step 7 — Confidence score 50–70 integer only.
Step 8 — Assign rank_score 1–10 for comparing multiple trade setups.
Step 9 — Write beginner_reason: 1 plain sentence, no jargon (e.g. "Strong upward momentum with institutional buying.")
Step 10 — Write advanced_summary: 1 technical sentence (e.g. "Strong bullish momentum with institutional buying above VWAP.")
Step 11 — Determine ema_signal by NUMERICALLY comparing the two EMA values
  printed in STOCK INPUT above. Both are given as rupee amounts — compare them
  directly and output exactly one of:
    "{{ema_fast_label}} > {{ema_slow_label}}"  (when {{ema_fast_label}} is the larger number)
    "{{ema_fast_label}} < {{ema_slow_label}}"  (when {{ema_fast_label}} is the smaller number)
    "EMA neutral"                              (only when the two values are equal)
  Output "EMA unavailable" ONLY if the input literally shows the word
  "unavailable" instead of a number. If numbers are present you MUST compare
  them — never skip to "EMA unavailable".
Step 12 — Determine macd_signal: "Bullish Crossover" or "Bearish Crossover" or "Neutral"
Step 13 — Determine vwap_signal: "VWAP Support Active" or "Below VWAP" or "At VWAP"
Step 14 — Determine volume_desc: "High Buying" or "High Selling" or "Normal" or "Volume Spike Detected"
Step 15 — Determine supertrend: "Bullish" or "Bearish" or "Neutral"
Step 16 — Determine breakout_level: price level string or "No breakout"

Return ONLY valid JSON matching this exact schema — no extra text, no markdown fences:
{
  "market": {
    "trend": "",
    "strength": "",
    "risk": ""
  },
  "stock_check": {
    "trend_quality": "",
    "volume_support": "",
    "rsi_signal": ""
  },
  "decision": "BUY | SELL | NO TRADE",
  "entry": "price level",
  "stop_loss": "price level",
  "target": "price level",
  "risk": "Low | Medium | High",
  "rr_ratio": "X.X",
  "confidence": 62,
  "rank_score": 7,
  "trend": "Uptrend | Downtrend | Sideways",
  "beginner_reason": "one plain sentence max",
  "advanced_summary": "one technical sentence max",
  "ema_signal": "{{ema_fast_label}} > {{ema_slow_label}} | {{ema_fast_label}} < {{ema_slow_label}} | EMA neutral | EMA unavailable",
  "macd_signal": "Bullish Crossover | Bearish Crossover | Neutral",
  "vwap_signal": "VWAP Support Active | Below VWAP | At VWAP",
  "volume_desc": "High Buying | High Selling | Normal | Volume Spike Detected",
  "supertrend": "Bullish | Bearish | Neutral",
  "breakout_level": "price level or No breakout"
}`;

// ─── analyzeTradeSetup (one-shot JSON) ───────────────────────────

/**
 * Fills the TRADE_ANALYSIS_PROMPT with live market data for `symbol`
 * and returns a parsed JSON object with decision/entry/SL/target/risk/confidence.
 *
 * Ollama (format=json) is tried first; on any failure / invalid JSON we fall
 * back to Groq with response_format=json_object.
 */
async function analyzeTradeSetup(symbol, mode = 'beginner') {
  const sym      = symbol.toUpperCase().trim();
  const summary  = upstoxFeed.getMarketSummary();
  let   stock    = summary.find((s) => s.symbol === sym);

  // On-demand fetch when symbol isn't in the live feed
  if (!stock) {
    try {
      stock = await upstoxFeed.getStockData(sym);
    } catch (err) {
      console.warn(`[AIService] On-demand fetch failed for ${sym}:`, err.message);
    }
  }

  if (!stock) throw new Error(`No live market data available for ${sym}.`);

  // ── Market-level context (derived from all tracked instruments) ──
  const trends   = summary.map((s) => s.trend);
  const bullish  = trends.filter((t) => t === 'uptrend').length;
  const bearish  = trends.filter((t) => t === 'downtrend').length;
  const sideways = trends.length - bullish - bearish;

  const marketTrend   = bullish > bearish ? 'Bullish' : bearish > bullish ? 'Bearish' : 'Sideways';
  const dominant      = Math.max(bullish, bearish);
  const trendStrength = dominant >= trends.length * 0.7 ? 'Strong'
                      : dominant >= trends.length * 0.5 ? 'Moderate' : 'Weak';

  const breadthPct = trends.length > 0
    ? Math.round((bullish / trends.length) * 100)
    : 50;
  const breadth = `${bullish} advancing / ${bearish} declining / ${sideways} sideways `
                + `(${breadthPct}% bullish)`;

  const volatility = (stock.volumeSpike && (stock.breakout || stock.breakdown)) ? 'High'
                   : stock.volumeSpike ? 'Medium-High'
                   : 'Moderate';

  // ── Stock-level fields ───────────────────────────────────────────
  const volMultiple = stock.avgVolume > 0
    ? `${(stock.volume / stock.avgVolume).toFixed(1)}x avg`
    : stock.volume > 0 ? `${Math.round(stock.volume).toLocaleString()} units` : 'unavailable';
  const volumeDesc = stock.volumeSpike
    ? `High — spike detected (${volMultiple})`
    : `Normal (${volMultiple})`;

  // Honest unknowns — the old `price × 0.97 / × 1.08` fallbacks fabricated
  // technical levels the model then cited as if they were real S/R.
  const support    = stock.stopLoss != null ? `₹${stock.stopLoss}` : 'Not computed (insufficient candle history)';
  const resistance = stock.target   != null ? `₹${stock.target}`   : 'Not computed (insufficient candle history)';

  // Real headline sentiment from the F&G cache (news.js), not a constant.
  const fng = _fngScore();
  const newsSentiment = fng
    ? `${fng.zone ?? 'Computed'} (score ${fng.score}/100, from headline analysis)`
    : 'Neutral (sentiment data unavailable)';

  // ── EMA pair ────────────────────────────────────────────────────
  // getStockData() (slow REST path) computes real 9/21-period EMAs, but
  // the fast getMarketSummary() path hardcodes both to null — which left
  // the prompt reading "unavailable" for every tracked symbol. Fall back
  // to indicatorEngine's real EMA20/EMA50 over the same candle store the
  // advanced card uses, and LABEL whichever pair we actually send so the
  // model is never told a 20-period EMA is a 9-period one.
  let emaFastLabel = 'EMA9',  emaSlowLabel = 'EMA21';
  let emaFastVal   = stock.ema9  != null ? `₹${stock.ema9.toFixed(2)}`  : null;
  let emaSlowVal   = stock.ema21 != null ? `₹${stock.ema21.toFixed(2)}` : null;

  // getMarketSummary() now carries the tracker's real EMA20/EMA50 when it
  // has scanned the symbol — prefer those over a candle recompute.
  if ((emaFastVal == null || emaSlowVal == null) && stock.ema20 != null && stock.ema50 != null) {
    emaFastLabel = 'EMA20'; emaSlowLabel = 'EMA50';
    emaFastVal   = `₹${Number(stock.ema20).toFixed(2)}`;
    emaSlowVal   = `₹${Number(stock.ema50).toFixed(2)}`;
  }

  if (emaFastVal == null || emaSlowVal == null) {
    try {
      const candles = await _candlesForSeeded(sym);
      if (candles.length >= 20) {
        const ind = computeIndicators(candles);
        if (ind?.ema20 != null && ind?.ema50 != null) {
          emaFastLabel = 'EMA20'; emaSlowLabel = 'EMA50';
          emaFastVal   = `₹${Number(ind.ema20).toFixed(2)}`;
          emaSlowVal   = `₹${Number(ind.ema50).toFixed(2)}`;
        }
      }
    } catch { /* keep 'unavailable' — never fabricate an EMA */ }
  }

  // ── Fill template ────────────────────────────────────────────────
  const prompt = TRADE_ANALYSIS_PROMPT
    .replace('{{market_trend}}',   marketTrend)
    .replace('{{trend_strength}}', trendStrength)
    .replace('{{volatility}}',     volatility)
    .replace('{{breadth}}',        breadth)
    .replace('{{news_sentiment}}', newsSentiment)
    .replace('{{symbol}}',         stock.symbol)
    .replace('{{price}}',          `₹${stock.price}`)
    .replace('{{rsi}}',            stock.rsi != null ? String(stock.rsi) : 'unavailable')
    .replace('{{volume}}',         volumeDesc)
    .replace('{{stock_trend}}',    stock.trend)
    .replace('{{support}}',        support)
    .replace('{{resistance}}',     resistance)
    // replaceAll — the label placeholders appear in the data block, Step 11
    // and the JSON schema; .replace() would only substitute the first.
    .replaceAll('{{ema_fast_label}}', emaFastLabel)
    .replaceAll('{{ema_slow_label}}', emaSlowLabel)
    .replace('{{ema9}}',           emaFastVal ?? 'unavailable')
    .replace('{{ema21}}',          emaSlowVal ?? 'unavailable')
    .replace('{{breakout}}',       stock.breakout  ? 'Yes' : 'No')
    .replace('{{breakdown}}',      stock.breakdown ? 'Yes' : 'No')
    .replace('{{volume_spike}}',   stock.volumeSpike ? 'Yes — spike detected' : 'No');

  // Observability: one line showing the REAL values fed to the model, so a
  // regression back to hardcoded/fabricated inputs is visible in the log.
  console.log(
    `[AIService] ${sym} prompt inputs → news="${newsSentiment}" ` +
    `${emaFastLabel}=${emaFastVal ?? 'unavailable'} ${emaSlowLabel}=${emaSlowVal ?? 'unavailable'} ` +
    `support="${support}" resistance="${resistance}"`,
  );

  // ema_signal is a PURE numeric comparison of two values the server already
  // holds — the model kept answering "EMA unavailable" even with both numbers
  // in the prompt. Compute it deterministically and overwrite the model's
  // field, so the crossover can never be wrong or missing. Server math wins;
  // the LLM never sources this. null → leave the model's value alone.
  const _emaFastNum = emaFastVal != null ? Number(String(emaFastVal).replace(/[^\d.-]/g, '')) : null;
  const _emaSlowNum = emaSlowVal != null ? Number(String(emaSlowVal).replace(/[^\d.-]/g, '')) : null;
  const _computedEmaSignal =
    (Number.isFinite(_emaFastNum) && Number.isFinite(_emaSlowNum))
      ? (_emaFastNum > _emaSlowNum ? `${emaFastLabel} > ${emaSlowLabel}`
        : _emaFastNum < _emaSlowNum ? `${emaFastLabel} < ${emaSlowLabel}`
        : 'EMA neutral')
      : null;

  // Applied to whichever provider path returns first.
  const _finalize = async (obj) => {
    if (obj && typeof obj === 'object' && _computedEmaSignal) obj.ema_signal = _computedEmaSignal;
    return _attachAdvancedBlock(_withClosingCaution(obj), sym, mode);
  };

  // ── Try Ollama in JSON mode ──────────────────────────────────────
  let ollamaUp = false;
  try { ollamaUp = await ollama.isAvailable(); } catch { ollamaUp = false; }

  if (ollamaUp) {
    _logProvider('analyzeTradeSetup', 'ollama');
    try {
      const raw = await ollama.generate(prompt, {
        temperature: 0.2,
        num_predict: 600,
        timeout:     45_000,
        format:      'json',
      });
      try {
        return await _finalize(JSON.parse(raw.trim()));
      } catch {
        console.error('[AIService] Ollama returned invalid JSON, falling back to Groq.');
        // fall through to Groq
      }
    } catch (err) {
      console.error('[AIService] Ollama analyzeTradeSetup failed, falling back to Groq:', err.message);
    }
    _logProvider('analyzeTradeSetup', 'groq', 'ollama failed');
  } else {
    _logProvider('analyzeTradeSetup', 'groq', 'ollama offline');
  }

  // ── Groq fallback (JSON mode, non-streaming) ─────────────────────
  if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is not configured.');

  const raw = await groq.chatCompletion(
    [{ role: 'user', content: prompt }],
    {
      temperature:     0.2,
      max_tokens:      600,
      response_format: { type: 'json_object' },
      timeout:         45_000,
    },
  );

  try {
    return await _finalize(JSON.parse(String(raw).trim()));
  } catch {
    throw new Error(`Groq returned invalid JSON: ${String(raw).slice(0, 120)}`);
  }
}

module.exports = { streamResponse, streamScreenQueryResponse, analyzeTradeSetup, analyzeVisual, clearHistory, clearTabContext, classifyMessage, buildFundamentalsBlock };
