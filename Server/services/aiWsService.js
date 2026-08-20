'use strict';

/**
 * aiWsService.js
 * ─────────────────────────────────────────────────────────────────
 * WebSocket connection handler for the /ai-voice endpoint.
 * One instance per connected client — each client gets its own
 * latest-frame buffer, busy-lock, and live_update interval.
 *
 * Smart-scan flow: screen_query frames are routed to Gemini only on
 * stock changes (new symbol, cooldown expired, or force_scan). All
 * continuous monitoring runs on Upstox + Ollama + indicators (free).
 *
 * Client → Server messages:
 *   { type: 'query',          text: string }            user text/voice query
 *   { type: 'screen_query',   query, frame }            screen-aware query (smart scan)
 *   { type: 'analyze_trade',  symbol: string }          structured JSON analysis
 *   { type: 'frame',          data: base64String }      periodic screen capture
 *   { type: 'force_scan'                       }        force next screen_query to call Gemini
 *   { type: 'clear_context'                    }        wipe AI conversation memory + tracker
 *
 * Server → Client messages:
 *   { type: 'connected',      message: string }         initial handshake
 *   { type: 'thinking'                        }         AI processing started
 *   { type: 'chunk',          text: string    }         streaming token delta
 *   { type: 'done',           fullText: string}         full response complete
 *   { type: 'trade_analysis', symbol, data    }         structured analysis result
 *   { type: 'live_update',    symbol, data    }         pushed alert when signal/SL/TP/RSI/decision changes
 *   { type: 'scan_queued',    message: string }         force_scan acknowledged
 *   { type: 'error',          message: string }         error during processing
 *   { type: 'context_cleared'                }          confirmed context wipe
 * ─────────────────────────────────────────────────────────────────
 */

const { WebSocket }    = require('ws');
const aiService        = require('./aiService');
const geminiVision     = require('./geminiVisionService');
const upstoxFeed       = require('./upstoxFeed');
const screenTracker    = require('./screenTracker');
const logger           = require('../src/config/logger');

const CLEANUP_DELAY_MS = 5 * 60 * 1000;

const LIVE_UPDATE_INTERVAL_MS = 10_000;

// ─── Global /ai-voice client registry ────────────────────────────
// Allows other modules to push broadcasts to all connected AI chat clients.

const _aiClients = new Set();

function broadcastSignal(payload) {
  const msg = JSON.stringify(payload);
  for (const client of _aiClients) {
    try {
      if (client.readyState === WebSocket.OPEN) client.send(msg);
    } catch { /* client gone */ }
  }
}

function handleConnection(ws) {
  _aiClients.add(ws);
  let _latestFrame = null;   // Most recent screen frame (base64 JPEG)
  let _busy        = false;  // Prevent overlapping AI calls per connection
  let _lastPushed  = null;   // Last live_update snapshot (for change detection)
  let _liveTimer   = null;

  function send(obj) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  // ─── live_update change detection ───────────────────────────────

  function _snapshotForCompare(symbol, data) {
    return {
      symbol,
      signal:      data.signal      ?? null,
      decision:    data.decision    ?? null,
      price:       data.price       ?? null,
      rsi:         data.rsi         ?? null,
      stopLoss:    data.stopLoss    ?? null,
      target:      data.target      ?? null,
      volumeSpike: !!data.volumeSpike,
    };
  }

  function _detectChanges(prev, cur) {
    const reasons = [];

    if (prev.signal !== cur.signal) {
      reasons.push(`Signal changed from ${prev.signal ?? 'none'} to ${cur.signal ?? 'none'}`);
    }
    if (prev.decision !== cur.decision) {
      reasons.push(`Decision changed: ${prev.decision ?? 'none'} → ${cur.decision ?? 'none'}`);
    }

    // Price crossing SL — was above, now at or below
    if (prev.stopLoss != null && cur.stopLoss != null &&
        prev.price != null && cur.price != null &&
        prev.price > prev.stopLoss && cur.price <= cur.stopLoss) {
      reasons.push(`Price hit SL at ₹${cur.stopLoss}!`);
    }
    // Price reaching target — was below, now at or above
    if (prev.target != null && cur.target != null &&
        prev.price != null && cur.price != null &&
        prev.price < prev.target && cur.price >= cur.target) {
      reasons.push(`Price reached target at ₹${cur.target}!`);
    }

    // RSI zone crossings
    if (prev.rsi != null && cur.rsi != null) {
      if (prev.rsi >= 30 && cur.rsi < 30) reasons.push(`RSI entered oversold zone (${cur.rsi})`);
      if (prev.rsi < 30 && cur.rsi >= 30) reasons.push(`RSI exited oversold zone (${cur.rsi})`);
      if (prev.rsi < 70 && cur.rsi >= 70) reasons.push(`RSI entered overbought zone (${cur.rsi})`);
      if (prev.rsi >= 70 && cur.rsi < 70) reasons.push(`RSI exited overbought zone (${cur.rsi})`);
    }

    // New volume spike (false → true only — toggling back is not actionable)
    if (!prev.volumeSpike && cur.volumeSpike) reasons.push('Volume spike detected');

    return reasons;
  }

  function _tickLiveUpdate() {
    const state = screenTracker.getState();
    if (!state.symbol) return;

    const data = screenTracker.getLiveAnalysis();
    if (!data) return;

    // Symbol changed (or first tick after detection) — emit a baseline update
    if (!_lastPushed || _lastPushed.symbol !== state.symbol) {
      send({
        type:   'live_update',
        symbol: state.symbol,
        data:   { ...data, change: `Now tracking ${state.symbol}` },
      });
      _lastPushed = _snapshotForCompare(state.symbol, data);
      return;
    }

    const cur     = _snapshotForCompare(state.symbol, data);
    const reasons = _detectChanges(_lastPushed, cur);
    if (reasons.length === 0) return;   // pure price drift — skip noise

    send({
      type:   'live_update',
      symbol: state.symbol,
      data:   { ...data, change: reasons.join('; ') },
    });
    _lastPushed = cur;
  }

  _liveTimer = setInterval(_tickLiveUpdate, LIVE_UPDATE_INTERVAL_MS);

  // ─── Message dispatch ───────────────────────────────────────────

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); }
    catch { return; }

    // Extract tabId from every message; store on ws object for cleanup
    const tabId = msg.tabId || ws._tabId || 'default';
    if (msg.tabId && !ws._tabId) ws._tabId = msg.tabId;

    switch (msg.type) {

      // ── Register new tab session ──────────────────────────────
      case 'init_session': {
        logger.info('WebSocket client connected', { tabId, userId: msg.userId || 'guest' });
        send({ type: 'session_ready', tabId, message: 'Session initialized' });
        break;
      }

      // ── Store latest screen frame ─────────────────────────────
      case 'frame':
        _latestFrame = msg.data ?? null;
        break;

      // ── Handle user query ─────────────────────────────────────
      case 'query': {
        const queryRaw    = (msg.text ?? '').trim();
        if (!queryRaw || _busy) return;
        _busy = true;

        const frame       = msg.frame ?? _latestFrame ?? null;
        const chatHistory = msg.chatHistory ?? [];
        const tracked     = screenTracker.getState().symbol;

        send({ type: 'thinking' });

        // Single pipeline for both vision (frame present) and plain-text
        // (no frame) queries — analyzeVisual's 3-mode classifier (greeting /
        // stock_question / decision) handles both: callVisionAI degrades to
        // text-only when frame is null, and the decision branch attaches the
        // same real computed-indicator advanced block (mode-aware) either
        // way. This keeps every trading question on the real pipeline —
        // never the old free-text template that invented its own numbers
        // and ignored the user's beginner/advanced choice.
        const query = tracked && !frame
          ? `[Currently focused on ${tracked}] ${queryRaw}`
          : queryRaw;

        try {
          const result = await aiService.analyzeVisual(tabId, frame, query, chatHistory, msg.mode);
          if (result.mode === 'text') {
            send({ type: 'text_reply', content: result.content });
          } else {
            send({ type: 'trade_analysis', symbol: result.signal?.stock ?? '', data: result.signal });
          }
        } catch (err) {
          send({ type: 'error', message: err.message });
        } finally {
          _busy = false;
        }
        break;
      }

      // ── Screen-aware query (smart scan) ───────────────────────
      // 1. Decide if Gemini Vision is justified (new stock / cooldown / force_scan)
      // 2. If yes: call Gemini, cache result. If no: use cached symbol.
      // 3. Look up live Upstox data for the (cached or fresh) symbol
      // 4. Stream a risk-aware AI response — no raw image to AI provider
      case 'screen_query': {
        const query = (msg.query ?? '').trim();
        const frame = msg.frame ?? null;
        if (!query || _busy) return;
        _busy = true;

        send({ type: 'thinking' });

        // ── Screen-awareness shortcut ───────────────────────────
        // If the user is asking ABOUT the screen itself (not about a
        // stock visible on it), route the frame directly to Groq Vision
        // so it can describe what's there. Skip the symbol-extraction
        // path which is meant for trading questions.
        const SCREEN_AWARENESS_PHRASES = [
          'see my screen', 'my screen', 'what do you see', 'describe my screen',
          'screen visible', 'can you see', 'what is on', 'what\'s on',
        ];
        const isScreenQuestion = SCREEN_AWARENESS_PHRASES.some(
          (p) => query.toLowerCase().includes(p),
        );
        const screenQueryTracked = screenTracker.getState().symbol;

        if (isScreenQuestion && frame) {
          logger.debug('WS message received', { type: 'screen_query:screen_awareness', tabId });
          await aiService.streamResponse(
            tabId,
            query,
            frame,
            (chunk)    => send({ type: 'chunk',   text: chunk }),
            (fullText) => { send({ type: 'done',  fullText }); _busy = false; },
            (errMsg)   => { send({ type: 'error', message: errMsg }); _busy = false; },
            screenQueryTracked,
          );
          return;
        }

        // ── Casual / greeting phrases — skip symbol extraction entirely ──
        const CASUAL_PHRASES = [
          'hi', 'hello', 'hey', 'hi ai', 'good morning', 'good afternoon',
          'good evening', 'thanks', 'thank you', 'ok', 'okay', 'bye',
          'is now ok', 'is my screen visible', 'can you hear me',
        ];
        const queryNorm = query.toLowerCase().trim().replace(/[!.?]+$/, '');
        const isCasual  = CASUAL_PHRASES.includes(queryNorm);
        if (isCasual) {
          logger.debug('WS message received', { type: 'screen_query:casual', tabId });
          await aiService.streamResponse(
            tabId,
            query,
            frame,
            (chunk)    => send({ type: 'chunk',   text: chunk }),
            (fullText) => { send({ type: 'done',  fullText }); _busy = false; },
            (errMsg)   => { send({ type: 'error', message: errMsg }); _busy = false; },
            screenQueryTracked,
          );
          return;
        }

        const willScan = screenTracker.shouldScanImage(frame);
        let symbol;

        if (willScan) {
          try {
            const detected = await geminiVision.extractStockFromImage(frame);
            // Resolve fuzzy / company-name extractions to a canonical NSE ticker
            const resolved = detected ? upstoxFeed.findSymbol(detected)?.ticker ?? detected : null;
            if (detected && resolved !== detected) {
              logger.debug('WS message received', { type: 'symbol_resolved', from: detected, to: resolved, tabId });
            }
            screenTracker.updateDetectedSymbol(resolved);
            const scanNum = screenTracker.getState().scanCount;
            logger.info('AI call initiated', { tabId, type: 'gemini_scan', scanNum, symbol: resolved ?? null });
          } catch (err) {
            logger.error('WS error', { error: err.message, tabId, type: 'symbol_extraction' });
            // Still record the API attempt so the daily counter advances.
            screenTracker.updateDetectedSymbol(null);
          }
          symbol = screenTracker.getState().symbol;
        } else {
          symbol = screenTracker.getState().symbol;
          logger.debug('WS message received', { type: 'screen_query:cached_symbol', symbol: symbol ?? null, tabId });
        }

        // Live data lookup (cached or fresh symbol)
        const summary    = upstoxFeed.getMarketSummary();
        let   symbolData = symbol
          ? (summary.find((s) => s.symbol === symbol) ?? null)
          : null;

        // On-demand fallback for symbols not in the live feed
        if (!symbolData && symbol) {
          try {
            symbolData = await upstoxFeed.getStockData(symbol);
            if (symbolData) logger.debug('WS message received', { type: 'on_demand_fetch', symbol, tabId });
          } catch (err) {
            logger.warn('WS on-demand fetch failed', { symbol, error: err.message, tabId });
          }
        }

        await aiService.streamScreenQueryResponse(
          tabId,
          query,
          symbol,
          symbolData,
          (chunk)    => send({ type: 'chunk',   text: chunk }),
          (fullText) => { send({ type: 'done',  fullText }); _busy = false; },
          (errMsg)   => { send({ type: 'error', message: errMsg }); _busy = false; },
        );
        break;
      }

      // ── Structured trade analysis (one-shot JSON response) ──────
      case 'analyze_trade': {
        const symbol = (msg.symbol ?? '').toUpperCase().trim();
        if (!symbol || _busy) return;
        _busy = true;
        send({ type: 'thinking' });
        try {
          const data = await aiService.analyzeTradeSetup(symbol, msg.mode);
          send({ type: 'trade_analysis', symbol, data });
        } catch (err) {
          send({ type: 'error', message: err.message });
        } finally {
          _busy = false;
        }
        break;
      }

      // ── Force a fresh Gemini scan on the next screen_query ─────
      case 'force_scan': {
        screenTracker.setState({ forceScan: true });
        send({ type: 'scan_queued', message: 'Next screen capture will be analyzed.' });
        break;
      }

      // ── Wipe conversation context + tracker ───────────────────
      case 'clear_context':
        aiService.clearHistory(tabId);
        screenTracker.reset();
        _lastPushed = null;
        send({ type: 'context_cleared' });
        break;

      default:
        break;
    }
  });

  ws.on('error', (err) => logger.error('WS error', { error: err.message, tabId: ws._tabId || 'unknown' }));
  ws.on('close', () => {
    _aiClients.delete(ws);
    if (_liveTimer) { clearInterval(_liveTimer); _liveTimer = null; }
    const closedTabId = ws._tabId;
    logger.info('WebSocket client disconnected', { tabId: closedTabId || 'unknown' });
    // Clean up per-tab AI context after 5 min (allows reconnects to resume)
    if (closedTabId) {
      setTimeout(() => {
        aiService.clearTabContext(closedTabId);
        logger.debug('WS message received', { type: 'context_cleanup', tabId: closedTabId });
      }, CLEANUP_DELAY_MS);
    }
  });

  // ── Initial handshake ─────────────────────────────────────────
  send({
    type:    'connected',
    message: 'Volnexis AI co-pilot online. Share your screen and ask me anything about the market.',
  });
  logger.info('AI call initiated', { tabId: 'pending_init', type: 'ws_connect' });
}

module.exports = { handleConnection, broadcastSignal };
