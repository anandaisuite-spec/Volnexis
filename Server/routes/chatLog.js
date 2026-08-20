'use strict';

const express    = require('express');
const router     = express.Router();
const ChatLog    = require('../src/db/modules/chatLog.module');
const logger     = require('../src/config/logger');
const groqClient = require('../services/groqClient');

// ── Weak title detection ──────────────────────────────────────────
// A title is weak when it has no finance content and the conversation
// may now contain better material. We always overwrite weak titles.

const WEAK_PHRASES = new Set([
  'hi','hello','hey','hlo','hii','hiii','yo','ok','okay','sup',
  'new chat','untitled','chat','start','begin','test','ping',
]);

// Finance-related words that make ANY title "strong"
const FINANCE_WORDS = /\b(stock|share|market|nifty|sensex|bank|trade|invest|crypto|bitcoin|ethereum|option|future|ipo|fund|etf|sip|portfolio|earn|profit|loss|buy|sell|hold|swing|breakout|support|resistance|rsi|macd|ema|chart|analysis|sector|equity|debt|mutual|index|indices|bull|bear|rally|correction|dividend|revenue|eps|pe ratio|quarterly|results?)\b/i;

function _isWeakTitle(title) {
  if (!title) return true;
  const t = title.trim().toLowerCase();
  if (t.length < 8) return true;
  if (WEAK_PHRASES.has(t)) return true;
  // Titles that are just a greeting or don't mention finance
  if (!FINANCE_WORDS.test(t)) return true;
  return false;
}

// ── Stock/finance entity detection (regex-based fallback) ─────────

const KNOWN_TICKERS = new Set([
  'NIFTY','SENSEX','BANKNIFTY','NIFTY50','FINNIFTY','MIDCAP',
  'RELIANCE','TCS','INFY','HDFCBANK','ICICIBANK','SBIN','WIPRO',
  'HINDUNILVR','BHARTIARTL','ITC','KOTAKBANK','LT','AXISBANK',
  'BAJFINANCE','ASIANPAINT','MARUTI','TITAN','SUNPHARMA','ULTRACEMCO',
  'NESTLEIND','BAJAJFINSV','TATAMOTORS','HCLTECH','NTPC','POWERGRID',
  'ONGC','JSWSTEEL','ADANIENT','ADANIPORTS','TATASTEEL','TECHM',
  'INDUSINDBK','HINDALCO','DRREDDY','CIPLA','BPCL','COALINDIA',
  'GRASIM','DIVISLAB','BRITANNIA','EICHERMOT','APOLLOHOSP','APOLLO','HEROMOTOCO',
  'AXIS BANK','AXIS','HDFC','KOTAK','ICICI','BAJAJ',
  'TESLA','NVIDIA','APPLE','AAPL','NVDA','TSLA','MSFT','GOOGL','AMZN',
  'META','NFLX','UBER','COIN','AMD','INTC','BTC','ETH','BITCOIN',
  'ETHEREUM','CRYPTO','SOLANA','SOL','BNB','DOGE','XRP','ADA',
]);

// Also recognise company names written naturally (e.g. "Axis Bank", "Tata Motors")
const COMPANY_NAME_MAP = {
  'AXIS BANK': 'Axis Bank', 'HDFC BANK': 'HDFC Bank', 'KOTAK BANK': 'Kotak Bank',
  'TATA MOTORS': 'Tata Motors', 'TATA STEEL': 'Tata Steel', 'TATA CONSULT': 'TCS',
  'STATE BANK': 'SBI', 'ICICI BANK': 'ICICI Bank', 'BAJAJ FINANCE': 'Bajaj Finance',
  'SUN PHARMA': 'Sun Pharma', 'ULTRA TECH': 'UltraTech', 'POWER GRID': 'PowerGrid',
  'ADANI ENT': 'Adani Ent', 'ADANI PORT': 'Adani Ports',
  'APOLLO HOSPITALS': 'Apollo Hospitals', 'APOLLO HOSPITAL': 'Apollo Hospitals',
  'APOLLO HOSP': 'Apollo Hospitals', 'APOLLOHOSP': 'Apollo Hospitals',
  'BAJAJ FINSERV': 'Bajaj Finserv', 'HERO MOTOCORP': 'Hero MotoCorp',
  'DR REDDY': 'Dr Reddy', 'ASIAN PAINTS': 'Asian Paints', 'BHARTI AIRTEL': 'Bharti Airtel',
};

// Recognise stock symbols / company names written naturally and return a
// nicely-cased display name (so "wipro" → "WIPRO", "bank nifty" → "BANK NIFTY").
const SYMBOL_DISPLAY = {
  'BANKNIFTY': 'BANK NIFTY', 'BANK NIFTY': 'BANK NIFTY',
  'FINNIFTY': 'FIN NIFTY', 'NIFTY50': 'NIFTY 50', 'NIFTY 50': 'NIFTY 50',
  'NIFTY': 'NIFTY', 'SENSEX': 'SENSEX', 'MIDCAP': 'MIDCAP',
};

// Scan ALL messages for a stock / index / company mention.
// Returns a display title (e.g. "WIPRO", "BANK NIFTY Analysis") or null.
function _detectStock(messages) {
  const text = messages.map((m) => m.content ?? '').join(' ').toUpperCase();

  // 1. Multi-word company names (most specific)
  for (const [pattern, display] of Object.entries(COMPANY_NAME_MAP)) {
    if (text.includes(pattern)) return `${display} Analysis`;
  }

  // 2. Named indices that read better with a label
  for (const [pattern, display] of Object.entries(SYMBOL_DISPLAY)) {
    if (new RegExp(`\\b${pattern}\\b`).test(text)) {
      // Indices get an "Analysis" suffix; plain tickers stand alone
      return /NIFTY|SENSEX|MIDCAP/.test(display) ? `${display} Analysis` : display;
    }
  }

  // 3. Single-token known tickers (RELIANCE, WIPRO, TCS, ...)
  const words = text.split(/\W+/);
  const ticker = words.find((w) => w.length >= 2 && KNOWN_TICKERS.has(w));
  if (ticker) return ticker;   // use the symbol itself, e.g. "WIPRO"

  return null;
}

// Build a title when no stock is detected:
//   → first non-greeting USER message, trimmed to 30 chars.
//   → null if the user has only sent greetings so far (keep scanning later).
function _firstTopicTitle(messages) {
  for (const m of messages) {
    if (m.role !== 'user') continue;
    const raw = String(m.content ?? '').trim();
    if (!raw) continue;
    if (WEAK_PHRASES.has(raw.toLowerCase())) continue;  // skip pure greetings
    // Strip a leading greeting if the message is "hi, should I buy ..."
    const cleaned = raw.replace(/^(hi|hello|hey|hlo|yo|sup|ok|okay)[\s,!.]+/i, '').trim();
    const candidate = (cleaned || raw).slice(0, 30).trim();
    if (candidate.length >= 3) return candidate;
  }
  return null;  // only greetings so far
}

function _fallbackTitle(messages) {
  // 1. Stock / index / company name wins
  const stock = _detectStock(messages);
  if (stock) return stock;

  // 2. Otherwise summarise from the first real user message
  return _firstTopicTitle(messages);
}

// GET /api/chatlog/getbyid/uid/:uid — all sessions for a user (no conversation payload)
// NOTE: must be registered before /getbyid/:aiid so Express doesn't match "uid" as an aiid
router.get('/getbyid/uid/:uid', async (req, res) => {
  try {
    const chatLogs = await ChatLog.find(
      { uid: req.params.uid },
      { aiid: 1, uid: 1, title: 1, access: 1, createdAt: 1, updatedAt: 1 },
    ).sort({ updatedAt: -1 });
    res.json({ success: true, count: chatLogs.length, data: chatLogs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/chatlog/getbyid/:aiid — single session by AI session ID
router.get('/getbyid/:aiid', async (req, res) => {
  try {
    const chatLog = await ChatLog.findOne({ aiid: req.params.aiid });
    if (!chatLog) return res.status(404).json({ success: false, message: 'Chat session not found' });
    res.json({ success: true, data: chatLog });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/chatlog?uid=xxx — all sessions for a user (sidebar list)
router.get('/', async (req, res) => {
  try {
    const { uid } = req.query;
    if (!uid) return res.status(400).json({ success: false, message: 'uid is required' });

    const logs = await ChatLog.find({ uid })
      .select('aiid title access createdAt updatedAt conversation')
      .sort({ updatedAt: -1 });

    res.json({ success: true, data: logs });
  } catch (err) {
    logger.error('ChatLog fetch failed', { error: err.message });
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/chatlog/:aiid — single session by AI session ID
router.get('/:aiid', async (req, res) => {
  try {
    const log = await ChatLog.findOne({ aiid: req.params.aiid });
    if (!log) return res.status(404).json({ success: false, message: 'Chat log not found' });
    res.json({ success: true, data: log });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/chatlog — create a new chat session
router.post('/', async (req, res) => {
  try {
    const { uid, aiid, title, access, conversation } = req.body;
    if (!uid || !aiid) {
      return res.status(400).json({ success: false, message: 'uid and aiid are required' });
    }

    const log = await ChatLog.create({
      uid,
      aiid,
      title:        title        || 'New Chat',
      access:       access       || 'beginner',
      conversation: conversation || [],
    });

    res.status(201).json({ success: true, data: log });
  } catch (err) {
    logger.error('ChatLog create failed', { error: err.message });
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/chatlog/:aiid/generate-title
// Analyses conversation and returns (and persists) a smart finance title.
// Always overwrites weak/greeting titles once finance context is found.
router.post('/:aiid/generate-title', async (req, res) => {
  try {
    const log = await ChatLog.findOne({ aiid: req.params.aiid });
    if (!log) return res.status(404).json({ success: false, message: 'Chat log not found' });

    const conv = log.conversation ?? [];
    if (conv.length === 0) return res.json({ success: true, title: log.title });

    // Only use messages with meaningful content (≥10 chars) for analysis
    const meaningful = conv.filter((m) => String(m.content ?? '').trim().length >= 10);

    // If no meaningful messages yet, keep current title and do not persist
    if (meaningful.length === 0) {
      return res.json({ success: true, title: log.title, skipped: true });
    }

    // If current title is already a strong finance title and no force flag, keep it
    const currentWeak = _isWeakTitle(log.title);
    if (!currentWeak && !req.body?.force) {
      return res.json({ success: true, title: log.title, skipped: true });
    }

    // Compute the regex fallback up-front (scans ALL messages for a stock/topic).
    // If the user has only sent greetings so far, this is null and we defer.
    const detectedStock = _detectStock(conv);
    const fallback = _fallbackTitle(conv);
    console.log(
      '[Title] messages scanned:', conv.length,
      '| detected:', detectedStock,
      '| fallback:', fallback,
      '| currentTitle:', log.title,
    );
    if (!fallback) {
      // Nothing to title yet (only greetings) — keep scanning on later turns.
      return res.json({ success: true, title: log.title, skipped: true });
    }

    const allText = conv.map((m) => m.content ?? '').join(' ');
    const hasFinance = FINANCE_WORDS.test(allText);

    // Build a compact transcript (max 12 messages, 150 chars each)
    const transcript = conv
      .slice(-12)   // use latest messages — better topic signal
      .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${String(m.content ?? '').slice(0, 150)}`)
      .join('\n');

    let title = null;

    // ── Groq AI title generation (only worthwhile with finance context) ──
    try {
      const groqOk = hasFinance && await groqClient.isAvailable();
      if (groqOk) {
        const raw = await groqClient.chatCompletion(
          [
            {
              role: 'system',
              content:
                'You are a title generator for a stock market AI assistant app.\n' +
                'Rules:\n' +
                '- Return ONLY the title. No explanation. No quotes. No punctuation at end.\n' +
                '- 3 to 6 words maximum.\n' +
                '- Always prefer stock names, company names, indices, crypto assets, or trading topics.\n' +
                '- If the conversation starts with a greeting (hi, hello, hey) but then discusses a finance topic, use the finance topic.\n' +
                '- NEVER return greetings as titles (hi, hello, hey, yo, ok).\n' +
                '- NEVER return vague titles like "Stock Discussion" if a specific stock is mentioned.\n' +
                'Good examples: Axis Bank Discussion, NIFTY Options Strategy, BTC Breakout Analysis, Reliance Swing Trade, HDFC Bank Earnings, BankNifty Trading Setup.\n' +
                'Bad examples: hi, hello, Market Chat, General Discussion, New Chat.',
            },
            {
              role: 'user',
              content: `Conversation:\n${transcript}\n\nTitle:`,
            },
          ],
          { max_tokens: 16, temperature: 0.2, timeout: 8_000 },
        );
        // Sanitise: strip quotes, markdown, trailing punctuation
        const cleaned = raw
          .trim()
          .replace(/^["'`*_#]+|["'`*_#]+$/g, '')
          .replace(/[.!?,]$/, '')
          .trim();

        // Reject if it's still a greeting or too short/long
        const isGreeting = WEAK_PHRASES.has(cleaned.toLowerCase());
        if (!isGreeting && cleaned.length >= 5 && cleaned.length <= 60) {
          title = cleaned;
        }
      }
    } catch { /* Groq unavailable — fall through to regex */ }

    // ── Regex fallback (stock name, else first non-greeting message) ──
    if (!title) title = fallback;

    // Guard: never persist a greeting as a title
    if (!title || WEAK_PHRASES.has(title.trim().toLowerCase())) {
      return res.json({ success: true, title: log.title, skipped: true });
    }

    console.log('[Title] persisting final title:', title, '(was:', log.title + ')');

    // Persist — always write when we have a finance title replacing a weak one
    await ChatLog.findOneAndUpdate(
      { aiid: req.params.aiid },
      { $set: { title } },
    );

    res.json({ success: true, title });
  } catch (err) {
    logger.error('generate-title failed', { error: err.message });
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/chatlog/:aiid/message — append a message
router.patch('/:aiid/message', async (req, res) => {
  try {
    const { role, content } = req.body;
    if (!role || !content) {
      return res.status(400).json({ success: false, message: 'role and content are required' });
    }

    const log = await ChatLog.findOneAndUpdate(
      { aiid: req.params.aiid },
      {
        $push: { conversation: { role, content, timestamp: new Date() } },
        $set:  { expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
      },
      { returnDocument: 'after' },
    );

    if (!log) return res.status(404).json({ success: false, message: 'Chat log not found' });
    res.json({ success: true, data: log });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/chatlog/:aiid — update title or access mode
router.patch('/:aiid', async (req, res) => {
  try {
    const { title, access } = req.body;
    const update = {};
    if (title  !== undefined) update.title  = title;
    if (access !== undefined) update.access = access;

    const log = await ChatLog.findOneAndUpdate(
      { aiid: req.params.aiid },
      { $set: update },
      { returnDocument: 'after' },
    );

    if (!log) return res.status(404).json({ success: false, message: 'Chat log not found' });
    res.json({ success: true, data: log });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/chatlog/:aiid — delete a session
router.delete('/:aiid', async (req, res) => {
  try {
    await ChatLog.findOneAndDelete({ aiid: req.params.aiid });
    res.json({ success: true, message: 'Chat log deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
