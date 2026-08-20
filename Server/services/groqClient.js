'use strict';

/**
 * groqClient.js
 * ─────────────────────────────────────────────────────────────────
 * Groq Cloud API client (OpenAI-compatible chat completions).
 * Uses Node's built-in `https` module — zero new dependencies.
 *
 * Public API:
 *   isAvailable()                              → Promise<boolean>
 *   chatCompletion(messages, opts)             → Promise<string>
 *   streamChatCompletion(messages, opts, onChunk) → Promise<string>
 *   visionQuery(prompt, base64Image, opts)     → Promise<string>
 * ─────────────────────────────────────────────────────────────────
 */

const https = require('https');

const HOST         = 'api.groq.com';
const PATH         = '/openai/v1/chat/completions';
const AVAIL_TTL_MS = 60 * 1_000;

// Read from env at call time so dotenv loading order doesn't matter.
const _textModel   = () => process.env.GROQ_TEXT_MODEL   ?? 'llama-3.3-70b-versatile';
// meta-llama/llama-4-scout-17b-16e-instruct was decommissioned (404
// model_not_found). qwen/qwen3.6-27b is the current vision-capable model —
// it is PREVIEW tier, so a 404 here is a live possibility again; see the
// model_not_found guard in chatCompletion().
const _visionModel = () => process.env.GROQ_VISION_MODEL ?? 'qwen/qwen3.6-27b';

// ─── Availability cache ──────────────────────────────────────────

let _availCache = { value: null, checkedAt: 0 };

function _apiKey() {
  // Read at call time — env may load after this module is required.
  return process.env.GROQ_API_KEY ?? '';
}

/**
 * Lightweight check — sends a minimal completion to verify the key works.
 * Cached for 60s.
 */
async function isAvailable() {
  const now = Date.now();
  if (_availCache.value !== null && now - _availCache.checkedAt < AVAIL_TTL_MS) {
    return _availCache.value;
  }
  if (!_apiKey()) {
    _availCache = { value: false, checkedAt: now };
    return false;
  }

  const ok = await new Promise((resolve) => {
    const body = JSON.stringify({
      model:      _textModel(),
      messages:   [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
    });
    const payload = Buffer.from(body, 'utf8');

    const req = https.request(
      {
        hostname: HOST,
        path:     PATH,
        method:   'POST',
        headers:  {
          'Authorization':  `Bearer ${_apiKey()}`,
          'Content-Type':   'application/json',
          'Content-Length': payload.length,
        },
        timeout: 5_000,
      },
      (res) => {
        res.resume();   // drain
        // 2xx (normal), 200, 400 (bad ping body but auth ok) all imply reachable + authorized
        // 401/403 = auth failure → not available
        const reachable = res.statusCode >= 200 && res.statusCode < 500
          && res.statusCode !== 401 && res.statusCode !== 403;
        resolve(reachable);
      },
    );
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', () => resolve(false));
    req.write(payload);
    req.end();
  });

  _availCache = { value: ok, checkedAt: now };
  return ok;
}

// ─── Internal: build a Groq request ──────────────────────────────

function _request(body, timeoutMs, onResponse, onError) {
  if (!_apiKey()) {
    return onError(new Error('GROQ_API_KEY is not configured on the server.'));
  }

  const payload = Buffer.from(JSON.stringify(body), 'utf8');

  const req = https.request(
    {
      hostname: HOST,
      path:     PATH,
      method:   'POST',
      headers:  {
        'Authorization':  `Bearer ${_apiKey()}`,
        'Content-Type':   'application/json',
        'Content-Length': payload.length,
      },
      timeout: timeoutMs,
    },
    (res) => onResponse(res, req),
  );

  req.on('timeout', () => req.destroy(new Error(`Groq request timed out after ${timeoutMs}ms`)));
  req.on('error', onError);
  req.write(payload);
  req.end();
  return req;
}

// Reasoning models (qwen3.6-27b) emit an internal <think>…</think> block
// before the answer. It must never reach the user or a JSON.parse(), so it
// is stripped centrally here — every consumer of this client is covered.
// An unterminated block (hit the token cap mid-thought) is also removed.
function _stripReasoning(text) {
  if (typeof text !== 'string' || !text.includes('<think>')) return text;
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
}

function _statusError(status, body) {
  if (status === 401) return new Error('Invalid GROQ_API_KEY (401 Unauthorized).');
  if (status === 429) {
    console.error(`[GroqClient] Rate-limited (429): ${String(body).slice(0, 200)}`);
    return new Error('Groq rate limit exceeded (429). Try again shortly.');
  }
  return new Error(`Groq HTTP ${status}: ${String(body).slice(0, 200)}`);
}

// ─── chatCompletion (non-streaming) ──────────────────────────────

/**
 * Non-streaming chat completion.
 *
 * @param {Array<{role:string,content:string|Array}>} messages
 * @param {object} opts - { model, temperature, max_tokens, response_format, timeout }
 * @returns {Promise<string>}
 */
function chatCompletion(messages, opts = {}) {
  const timeoutMs = opts.timeout ?? 30_000;

  const body = {
    model:       opts.model       ?? _textModel(),
    messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens:  opts.max_tokens  ?? 512,
    stream:      false,
  };
  if (opts.response_format) body.response_format = opts.response_format;

  return new Promise((resolve, reject) => {
    _request(body, timeoutMs,
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data',  (c) => { raw += c; });
        res.on('end',   () => {
          // Decommissioned-model failsafe: Groq retires models (Llama-4-Scout
          // went 404 mid-deployment). Surface an actionable message naming the
          // env var to change, instead of a generic HTTP 404.
          if (res.statusCode === 404) {
            const parsed = (() => { try { return JSON.parse(raw); } catch { return {}; } })();
            if (parsed?.error?.code === 'model_not_found') {
              return reject(new Error(
                `GROQ_VISION_MODEL "${body.model}" returned 404 model_not_found. Update GROQ_VISION_MODEL in .env.`,
              ));
            }
          }
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(_statusError(res.statusCode, raw));
          }
          try {
            const obj  = JSON.parse(raw);
            const text = obj?.choices?.[0]?.message?.content ?? '';
            resolve(_stripReasoning(text));
          } catch (err) {
            reject(new Error(`Groq returned non-JSON: ${raw.slice(0, 120)}`));
          }
        });
        res.on('error', reject);
      },
      reject,
    );
  });
}

// ─── streamChatCompletion (SSE) ──────────────────────────────────

/**
 * Streaming chat completion via SSE.
 *
 * @param {Array} messages
 * @param {object} opts - { model, temperature, max_tokens, timeout }
 * @param {Function} onChunk - called with each text delta
 * @returns {Promise<string>} full concatenated text
 */
function streamChatCompletion(messages, opts = {}, onChunk = () => {}) {
  const timeoutMs = opts.timeout ?? 30_000;

  const body = {
    model:       opts.model       ?? _textModel(),
    messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens:  opts.max_tokens  ?? 512,
    stream:      true,
  };
  if (opts.response_format) body.response_format = opts.response_format;

  return new Promise((resolve, reject) => {
    let buffer  = '';
    let full    = '';
    let settled = false;
    // Reasoning-model <think> suppression for the STREAMING path: deltas are
    // forwarded live, so the block must be filtered as it arrives — cleaning
    // only the final text would still flash the monologue at the user.
    let inThink   = false;
    let thinkTail = '';   // carries a tag split across chunk boundaries

    const emitFiltered = (delta, onChunkFn) => {
      let s = thinkTail + delta;
      thinkTail = '';
      let out = '';
      while (s.length) {
        if (inThink) {
          const end = s.search(/<\/think>/i);
          if (end === -1) {
            // keep a small tail in case "</think>" straddles two chunks
            thinkTail = s.slice(-8);
            return out;
          }
          s = s.slice(end + 8);
          inThink = false;
        } else {
          const start = s.search(/<think>/i);
          if (start === -1) {
            const keep = /<(t(h(i(n(k)?)?)?)?)?$/i.exec(s);
            if (keep) { out += s.slice(0, keep.index); thinkTail = s.slice(keep.index); }
            else out += s;
            s = '';
          } else {
            out += s.slice(0, start);
            s = s.slice(start + 7);
            inThink = true;
          }
        }
      }
      if (out) { try { onChunkFn(out); } catch { /* swallow consumer errors */ } }
      return out;
    };

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (err) reject(err); else resolve(_stripReasoning(value));
    };

    _request(body, timeoutMs,
      (res, req) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          let errBody = '';
          res.on('data', (c) => { errBody += c.toString('utf8'); });
          res.on('end',  () => {
            // Same decommissioned-model failsafe as chatCompletion(). The
            // vision path streams, so without this a retired model would
            // surface as a generic HTTP 404 and skip graceful degradation.
            if (res.statusCode === 404) {
              const parsed = (() => { try { return JSON.parse(errBody); } catch { return {}; } })();
              if (parsed?.error?.code === 'model_not_found') {
                return finish(new Error(
                  `GROQ_VISION_MODEL "${body.model}" returned 404 model_not_found. Update GROQ_VISION_MODEL in .env.`,
                ));
              }
            }
            finish(_statusError(res.statusCode, errBody));
          });
          return;
        }

        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          // SSE records are separated by \n\n; each record may have multiple
          // "field: value" lines. Process line-by-line; only handle "data: ".
          let nl;
          while ((nl = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, nl).replace(/\r$/, '');
            buffer    = buffer.slice(nl + 1);
            if (!line.startsWith('data: ')) continue;

            const payload = line.slice(6).trim();
            if (payload === '[DONE]') return finish(null, full);

            let obj;
            try { obj = JSON.parse(payload); }
            catch { continue; }

            const delta = obj?.choices?.[0]?.delta?.content ?? '';
            if (delta) {
              full += delta;                    // raw; cleaned in finish()
              emitFiltered(delta, onChunk);     // user sees no <think> block
            }
            // finish_reason set on the last chunk; [DONE] still follows
            // so we wait for it to terminate cleanly.
          }
        });

        res.on('end',   () => finish(null, full));
        res.on('error', (err) => finish(err));
        req.on('error', (err) => finish(err));
      },
      (err) => finish(err),
    );
  });
}

// ─── visionQuery (multimodal convenience wrapper) ────────────────

/**
 * Send a single user message containing a text prompt + base64 image.
 * Used for one-shot image analysis (symbol extraction, screen review).
 *
 * @param {string} prompt
 * @param {string} base64Image - raw base64 (no data: prefix needed)
 * @param {object} opts - { model, temperature, max_tokens, timeout }
 * @returns {Promise<string>}
 */
function visionQuery(prompt, base64Image, opts = {}) {
  // Strip any incoming data-URL prefix; we always rebuild it ourselves.
  const raw = String(base64Image).replace(/^data:image\/[a-z]+;base64,/, '');

  const messages = [
    {
      role: 'user',
      content: [
        { type: 'text',      text: prompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${raw}` } },
      ],
    },
  ];

  return chatCompletion(messages, {
    model:       opts.model       ?? _visionModel(),
    temperature: opts.temperature ?? 0.1,
    max_tokens:  opts.max_tokens  ?? 50,
    timeout:     opts.timeout     ?? 30_000,
  });
}

module.exports = { isAvailable, chatCompletion, streamChatCompletion, visionQuery };
