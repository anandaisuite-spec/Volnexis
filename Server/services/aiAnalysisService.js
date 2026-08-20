'use strict';

/**
 * aiAnalysisService.js
 * ─────────────────────────────────────────────────────────────────
 * Orchestrates the signal-explanation pipeline:
 *   computeIndicators → buildPrompt → Ollama (primary) → Groq (fallback)
 *
 * This is the "indicator explanation" layer — separate from the
 * screen-share / streaming voice path in aiService.js.
 *
 * Public API:
 *   getAnalysis(symbol, candles)  → { symbol, indicators, explanation, provider, timestamp }
 * ─────────────────────────────────────────────────────────────────
 */

const { computeIndicators } = require('./indicatorEngine');
const { buildPrompt }       = require('./signalBuilder');
const ollama                = require('./ollamaClient');
const groq                  = require('./groqClient');

const OLLAMA_TIMEOUT_MS = 8_000;

// ─── Ollama one-shot wrapper (8-second hard timeout) ──────────────

/**
 * Ask Ollama via /api/generate with an 8-second timeout.
 * Throws on timeout or connection failure so the caller can fallback.
 *
 * @param {string} prompt
 * @returns {Promise<string>}
 */
async function _ollamaAnalyze(prompt) {
  const text = await ollama.generate(prompt, {
    model:       process.env.OLLAMA_MODEL || 'llama3:latest',
    temperature: 0.3,
    num_predict: 250,
    timeout:     OLLAMA_TIMEOUT_MS,
  });
  return text;
}

// ─── Groq one-shot wrapper ────────────────────────────────────────

/**
 * Ask Groq via chat/completions (non-streaming).
 *
 * @param {string} prompt
 * @returns {Promise<string>}
 */
async function _groqAnalyze(prompt) {
  const text = await groq.chatCompletion(
    [{ role: 'user', content: prompt }],
    {
      model:       'llama3-8b-8192',
      temperature: 0.3,
      max_tokens:  250,
      timeout:     20_000,
    },
  );
  return text;
}

// ─── Public API ───────────────────────────────────────────────────

/**
 * getAnalysis
 *
 * @param {string} symbol  NSE/BSE ticker (e.g. 'RELIANCE', 'NSE:NIFTY')
 * @param {Array<{open, high, low, close, volume}>} candles  Oldest → newest.
 * @returns {Promise<{
 *   symbol:      string,
 *   indicators:  object,
 *   explanation: string,
 *   provider:    'ollama'|'groq',
 *   timestamp:   string,
 * }>}
 */
async function getAnalysis(symbol, candles) {
  // Step 1 — compute indicators (synchronous, pure)
  const indicators = computeIndicators(candles);

  // Step 2 — build prompt
  const prompt = buildPrompt(symbol, indicators);

  // Step 3 — try Ollama, fallback to Groq
  let explanation = '';
  let provider    = 'ollama';

  try {
    explanation = await _ollamaAnalyze(prompt);
    console.log('[AI] provider: ollama');
  } catch (ollamaErr) {
    console.error('[AI] Ollama failed:', ollamaErr.message, '— falling back to Groq');
    try {
      explanation = await _groqAnalyze(prompt);
      provider    = 'groq';
      console.log('[AI] provider: groq');
    } catch (groqErr) {
      console.error('[AI] Groq also failed:', groqErr.message);
      throw groqErr;   // surface to caller — both providers exhausted
    }
  }

  return {
    symbol,
    indicators,
    explanation: explanation.trim(),
    provider,
    timestamp: new Date().toISOString(),
  };
}

module.exports = { getAnalysis };
