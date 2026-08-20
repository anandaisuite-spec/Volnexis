'use strict';

/**
 * ollamaClient.js
 * ─────────────────────────────────────────────────────────────────
 * Lightweight HTTP client for the local Ollama REST API.
 * Uses Node's built-in `http` module — zero new dependencies.
 *
 * Public API:
 *   isAvailable()                          → Promise<boolean>
 *   streamChat(messages, opts, onChunk)    → Promise<string>
 *   generate(prompt, opts)                 → Promise<string>
 * ─────────────────────────────────────────────────────────────────
 */

const http = require('http');
const { URL } = require('url');

const DEFAULT_HOST    = process.env.OLLAMA_HOST  || 'http://localhost:11434';
const DEFAULT_MODEL   = process.env.OLLAMA_MODEL || 'llama3:latest';
const AVAILABILITY_TTL_MS = 30 * 1_000;   // 30-second cache
const PING_TIMEOUT_MS     = 3_000;

// ─── Availability cache ──────────────────────────────────────────

let _availCache = { value: null, checkedAt: 0 };

function _resolveHost() {
  // Allow OLLAMA_HOST to change between calls (helpful in tests)
  return process.env.OLLAMA_HOST || DEFAULT_HOST;
}

function _resolveModel(opts) {
  return (opts && opts.model) || process.env.OLLAMA_MODEL || DEFAULT_MODEL;
}

/**
 * Ping `GET /api/tags` with a 3s timeout. Caches the answer for 30s.
 */
async function isAvailable() {
  const now = Date.now();
  if (_availCache.value !== null && now - _availCache.checkedAt < AVAILABILITY_TTL_MS) {
    return _availCache.value;
  }

  const ok = await new Promise((resolve) => {
    let url;
    try { url = new URL('/api/tags', _resolveHost()); }
    catch { return resolve(false); }

    const req = http.request(
      {
        hostname: url.hostname,
        port:     url.port || 80,
        path:     url.pathname,
        method:   'GET',
        timeout:  PING_TIMEOUT_MS,
      },
      (res) => {
        // Drain so the socket can be reused
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      },
    );

    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', () => resolve(false));
    req.end();
  });

  _availCache = { value: ok, checkedAt: now };
  return ok;
}

// ─── Internal: make a POST request to Ollama ─────────────────────

function _postRequest(pathname, body, timeoutMs, onResponse, onError) {
  let url;
  try { url = new URL(pathname, _resolveHost()); }
  catch (err) { return onError(err); }

  const payload = Buffer.from(JSON.stringify(body), 'utf8');

  const req = http.request(
    {
      hostname: url.hostname,
      port:     url.port || 80,
      path:     url.pathname,
      method:   'POST',
      headers:  {
        'Content-Type':   'application/json',
        'Content-Length': payload.length,
      },
      timeout:  timeoutMs,
    },
    (res) => onResponse(res, req),
  );

  req.on('timeout', () => {
    req.destroy(new Error(`Ollama request timed out after ${timeoutMs}ms`));
  });
  req.on('error', onError);
  req.write(payload);
  req.end();

  return req;
}

// ─── streamChat ──────────────────────────────────────────────────

/**
 * Stream a chat completion from Ollama's /api/chat endpoint.
 *
 * @param {Array<{role:string,content:string}>} messages
 * @param {object}   opts        - { model, temperature, num_predict, timeout }
 * @param {Function} onChunk     - Called with each text delta as it arrives
 * @returns {Promise<string>} full concatenated response
 */
function streamChat(messages, opts = {}, onChunk = () => {}) {
  const timeoutMs = opts.timeout ?? 30_000;

  const body = {
    model:    _resolveModel(opts),
    messages,
    stream:   true,
    options:  {
      temperature: opts.temperature ?? 0.4,
      num_predict: opts.num_predict ?? 150,
    },
  };

  return new Promise((resolve, reject) => {
    let buffer  = '';
    let full    = '';
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (err) reject(err); else resolve(value);
    };

    _postRequest('/api/chat', body, timeoutMs,
      (res, req) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          let errBody = '';
          res.on('data', (c) => { errBody += c.toString('utf8'); });
          res.on('end', () => finish(new Error(`Ollama HTTP ${res.statusCode}: ${errBody.slice(0, 200)}`)));
          return;
        }

        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          // Each Ollama stream record is one JSON object terminated by \n.
          // A network chunk may split mid-record, so keep the trailing partial.
          let nl;
          while ((nl = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer    = buffer.slice(nl + 1);
            if (!line) continue;

            let obj;
            try { obj = JSON.parse(line); }
            catch { continue; }

            // /api/chat → { message: { role, content }, done }
            const delta = obj?.message?.content ?? '';
            if (delta) {
              full += delta;
              try { onChunk(delta); } catch { /* swallow consumer errors */ }
            }

            if (obj.done) {
              // Drain any remaining buffer content in the same way (defensive)
              return finish(null, full);
            }
          }
        });

        res.on('end',   () => finish(null, full));
        res.on('error', (err) => finish(err));

        // Bubble request-level errors (e.g. timeout fired mid-stream)
        req.on('error', (err) => finish(err));
      },
      (err) => finish(err),
    );
  });
}

// ─── generate (one-shot, non-streaming) ──────────────────────────

/**
 * One-shot completion from Ollama's /api/generate endpoint.
 * Used for JSON-mode trade analysis where streaming isn't needed.
 *
 * @param {string} prompt
 * @param {object} opts - { model, temperature, num_predict, timeout, format }
 * @returns {Promise<string>} response text
 */
function generate(prompt, opts = {}) {
  const timeoutMs = opts.timeout ?? 45_000;

  const body = {
    model:   _resolveModel(opts),
    prompt,
    stream:  false,
    options: {
      temperature: opts.temperature ?? 0.2,
      num_predict: opts.num_predict ?? 600,
    },
  };
  if (opts.format) body.format = opts.format;   // e.g. 'json'

  return new Promise((resolve, reject) => {
    _postRequest('/api/generate', body, timeoutMs,
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data',  (c) => { raw += c; });
        res.on('end',   () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`Ollama HTTP ${res.statusCode}: ${raw.slice(0, 200)}`));
          }
          try {
            const obj = JSON.parse(raw);
            resolve(obj.response ?? '');
          } catch (err) {
            reject(new Error(`Ollama returned non-JSON envelope: ${raw.slice(0, 120)}`));
          }
        });
        res.on('error', reject);
      },
      reject,
    );
  });
}

module.exports = { isAvailable, streamChat, generate };
