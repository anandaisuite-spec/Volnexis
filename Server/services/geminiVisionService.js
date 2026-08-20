/**
 * geminiVisionService.js
 * ─────────────────────────────────────────────────────────────────
 * Vision analysis for the POST /api/analyze-screen REST endpoint
 * and the /ai-voice screen_query symbol-extraction step.
 *
 * NOTE on the filename: kept as `geminiVisionService.js` so existing
 * imports (routes/aiScreen.js, services/aiWsService.js) keep working
 * without changes. The implementation now uses Groq (Llama 4 Scout)
 * under the hood — Gemini was retired in favour of higher free-tier
 * limits + faster inference.
 *
 * Public API (signatures unchanged):
 *   analyzeScreen(text, image)        → Promise<string>
 *   extractStockFromImage(base64)     → Promise<string|null>
 * ─────────────────────────────────────────────────────────────────
 */

'use strict';

const groq = require('./groqClient');

const SYSTEM_INSTRUCTION = `
You are a sharp visual analyst. When given a screenshot and a question:
- Respond in 1-3 short sentences maximum.
- If the image shows a product: state whether it looks good or bad and give one reason.
- If the image shows a stock chart or trading screen: give a quick trend insight (up/down/sideways) with a specific observation.
- Be direct and practical. No filler phrases. No markdown.
`.trim();

/**
 * Analyse a screen image with an accompanying text prompt.
 *
 * @param {string} text  - User's question or voice transcript
 * @param {string} image - base64 data URL ("data:image/jpeg;base64,...")
 *                         OR raw base64 string without the prefix
 * @returns {Promise<string>} Groq's reply text
 */
async function analyzeScreen(text, image) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }
  if (!text && !image) {
    throw new Error('At least one of text or image is required.');
  }

  // Build a single user turn whose content matches the modality available.
  const userContent = [];
  if (text)  userContent.push({ type: 'text', text });
  if (image) {
    const raw = String(image).replace(/^data:image\/[a-z]+;base64,/, '');
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${raw}` },
    });
  }

  const messages = [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    { role: 'user',   content: userContent },
  ];

  // An image REQUIRES the vision model. chatCompletion() defaults to the
  // TEXT model, which rejects image parts outright with
  // HTTP 400 "messages[].content must be a string" — so every screenshot
  // request to this endpoint used to fail. Text-only calls keep the
  // (faster, better) text model via the client's own default.
  // Token budget: the vision model is a REASONING model — it spends tokens
  // on an internal <think> block (stripped by groqClient) before emitting
  // any answer, so a small cap returns an empty string. 200 was too tight.
  const reply = await groq.chatCompletion(messages, {
    model:       image ? (process.env.GROQ_VISION_MODEL ?? 'qwen/qwen3.6-27b') : undefined,
    temperature: 0.3,
    max_tokens:  image ? 900 : 200,
  });

  return String(reply).trim();
}

// ─── Stock symbol extraction ──────────────────────────────────────

/**
 * Ask Groq Vision to identify the NSE/BSE stock symbol visible on screen.
 *
 * @param {string} base64 - Raw base64 JPEG (data: prefix tolerated)
 * @returns {Promise<string|null>} Uppercase symbol like "RELIANCE" or null
 */
async function extractStockFromImage(base64) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }

  const prompt =
    'Identify the stock visible on this screen and return the EXACT NSE ticker symbol — ' +
    'NOT the company name. For example: return RELIANCE not "Reliance Industries", ' +
    'return INFY not "Infosys", return TCS not "Tata Consultancy Services", ' +
    'return HDFCBANK not "HDFC Bank", return M&M not "Mahindra & Mahindra". ' +
    'Return ONLY the ticker in uppercase — no other words, no punctuation, no quotes. ' +
    'If no stock symbol is clearly visible, return the word NULL.';

  // max_tokens was 16 — enough for a ticker, but the vision model is a
  // REASONING model that spends its budget on an internal <think> block
  // first (groqClient strips it). At 16 (and even 128) the answer never
  // got emitted, so this always returned null and screen-based symbol
  // detection silently never worked. The budget must cover reasoning.
  const reply = await groq.visionQuery(prompt, base64, {
    temperature: 0.1,
    max_tokens:  512,
  });

  const text = String(reply).trim().toUpperCase().replace(/[".]+$/g, '').replace(/^["']+/g, '');
  // Accept plausible NSE tickers (letters, &, -; 2–15 chars). Downstream
  // findSymbol() will normalise any near-misses to the canonical ticker.
  if (/^[A-Z][A-Z&-]{1,14}$/.test(text) && text !== 'NULL') return text;
  return null;
}

module.exports = { analyzeScreen, extractStockFromImage };
