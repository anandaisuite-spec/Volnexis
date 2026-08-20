'use strict';

require('express-async-errors'); // must be first — patches Express to forward async errors
require('dotenv').config();

const http       = require('http');
const express    = require('express');
const cors       = require('cors');
const morgan     = require('morgan');
const { randomUUID }    = require('crypto');
const { errorResponse } = require('./utils/errorResponse');
const { WebSocketServer } = require('ws');

const connectDB       = require('./config/db');
const marketRoutes    = require('./routes/market');
const aiScreenRoute   = require('./routes/aiScreen');
const analysisRoute   = require('./routes/analysis');
const chatRoutes          = require('./routes/chat');
const landingPageRoutes   = require('./src/app/ServiceLandingPage/LandingPage.route');
const tradeRoutes         = require('./routes/trades');
const upstoxRoutes        = require('./routes/upstox');
const newsRoutes          = require('./routes/news');
const chatLogRoutes       = require('./src/app/AiChatlog/Chat.route');
const aiVisualRoutes      = require('./src/app/AiVisual/Ai.route');
const uploadRoutes        = require('./routes/upload');
const userRoutes          = require('./routes/user');
const logger         = require('./src/config/logger');
const { apiLimiter, authLimiter, marketLimiter } = require('./src/config/rateLimiter');
const requestLogger  = require('./src/middleware/requestLogger');
const marketData      = require('./services/marketDataService');
const upstoxFeed      = require('./services/upstoxFeed');
const aiWsHandler     = require('./services/aiWsService');
const aiSignalWs      = require('./services/aiSignalWsService');
const symbolTracker   = require('./services/symbolTracker');

const PORT       = parseInt(process.env.PORT ?? '3001', 10);
const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:5173';

connectDB();

// ─── Express ──────────────────────────────────────────────────────

const app = express();

app.use(cors({
  origin:         [CLIENT_URL, 'http://localhost:3000', 'http://localhost:5173', 'http://localhost:4173'],
  methods:        ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials:    true,
}));

app.use(express.json());

// Attach a short request ID to every request for tracing
app.use((req, res, next) => {
  req.id = randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
});

// HTTP request logging (morgan) — :id :method :url :status :response-time ms
morgan.token('id', (req) => (req.id ?? '').slice(0, 8));
app.use(morgan(':id :method :url :status :response-time ms'));

// Legacy structured request logger
app.use(requestLogger);

// General API rate limiting — all routes
app.use('/api/', apiLimiter);

// ─── REST routes ──────────────────────────────────────────────────

app.get('/api/health', (req, res) => {
  res.json({
    status:    'ok',
    service:   'Volnexis Market Data Server',
    version:   '2.0.0',
    uptime:    Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});


app.use('/api/market', marketLimiter, marketRoutes);
app.use('/api',        aiScreenRoute);
app.use('/api',        analysisRoute);
app.use('/api/chat',   chatRoutes);
app.use('/api/auth',   authLimiter, landingPageRoutes);
app.use('/api/trades', marketLimiter, tradeRoutes);
app.use('/api/upstox', apiLimiter,    upstoxRoutes);
app.use('/api/news',    apiLimiter,    newsRoutes);
app.use('/api/chatlog',  apiLimiter,   chatLogRoutes);
app.use('/api/aivisual', apiLimiter,   aiVisualRoutes);
app.use('/api/upload',   apiLimiter,   uploadRoutes);
app.use('/api/user',     apiLimiter,   userRoutes);

// Uploaded avatars — local disk (move to R2 once its token gains write access)
app.use('/uploads', express.static(require('path').join(__dirname, 'uploads')));

// 404 — no route matched
app.use((req, res) => {
  errorResponse(res, 404, `Route not found: ${req.method} ${req.path}`);
});

// Global error handler — catches all thrown errors and async errors via express-async-errors
app.use((err, req, res, _next) => {
  logger.error(`${req.method} ${req.path} — ${err.message}`, { requestId: req.id, stack: err.stack });

  if (process.env.NODE_ENV !== 'production') {
    console.error(`[Error] ${req.method} ${req.path} —`, err.message);
    console.error(err.stack);
  }

  if (err.name === 'ValidationError') {
    return errorResponse(res, 400, 'Validation error', err.message);
  }
  if (err.name === 'CastError') {
    return errorResponse(res, 400, 'Invalid ID format');
  }
  if (err.code === 11000) {
    return errorResponse(res, 409, 'Duplicate entry');
  }

  const status  = err.status ?? err.statusCode ?? 500;
  const message = err.message ?? 'Internal server error';
  errorResponse(res, status, message, process.env.NODE_ENV !== 'production' ? err.stack : null);
});

// ─── HTTP + WebSocket servers ─────────────────────────────────────

const server = http.createServer(app);

const wss   = new WebSocketServer({ noServer: true });
const aiWss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
  } else if (pathname === '/ai-voice') {
    aiWss.handleUpgrade(request, socket, head, (ws) => aiWss.emit('connection', ws, request));
  } else {
    socket.destroy();
  }
});

aiWss.on('connection', aiWsHandler.handleConnection);

wss.on('connection', (ws, req) => {
  const ip = req.socket.remoteAddress ?? 'unknown';
  console.log(`[WS] Client connected from ${ip} (total: ${wss.clients.size})`);

  marketData.addClient(ws);
  aiSignalWs.registerClient(ws);

  ws.on('message', (raw) => marketData.handleClientMessage(ws, raw.toString()));
  ws.on('close',   (code) => {
    marketData.removeClient(ws);
    aiSignalWs.removeClient(ws);
    console.log(`[WS] Client disconnected (${code}) — total: ${wss.clients.size}`);
  });
  ws.on('error', (err) => {
    console.error(`[WS] Client error: ${err.message}`);
    marketData.removeClient(ws);
    aiSignalWs.removeClient(ws);
  });

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
});

// Heartbeat — terminate stale connections every 30s
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) { marketData.removeClient(ws); return ws.terminate(); }
    ws.isAlive = false;
    ws.ping();
  });
}, 30_000);

wss.on('close', () => clearInterval(heartbeat));

// ─── Boot ─────────────────────────────────────────────────────────

server.listen(PORT, async () => {
  console.log('');
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║         VOLNEXIS MARKET DATA SERVER  v2              ║');
  console.log('╠══════════════════════════════════════════════════════╣');
  console.log(`║  HTTP     → http://localhost:${PORT}                   ║`);
  console.log(`║  WS       → ws://localhost:${PORT}/ws                  ║`);
  console.log(`║  AI Voice → ws://localhost:${PORT}/ai-voice            ║`);
  console.log(`║  Feed     → Upstox REST polling (indices 5s / equities 30s)  ║`);
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('');
  logger.info('Volnexis server started', { port: PORT, env: process.env.NODE_ENV || 'development' });

  // ── Upstox token (PRIMARY feed) ───────────────────────────────────
  // The manager seeds from .env / token file on require; the expiry-watch
  // scheduler warns as expiry nears. upstoxAutoLogin handles the actual
  // daily refresh headlessly (Playwright) at 03:25 IST, and runs once now
  // if no valid token exists.
  const upstoxToken     = require('./services/upstoxTokenManager');
  const upstoxAutoLogin = require('./services/upstoxAutoLogin');
  upstoxToken.startScheduler();

  if (upstoxToken.hasValidToken()) {
    console.log(`[Boot] Upstox token valid until ${new Date(upstoxToken.getExpiresAt()).toISOString()}`);
  } else {
    console.warn(`[Boot] ⚠️  No valid Upstox token — attempting headless auto-login…`);
    console.warn(`[Boot]    (manual fallback: http://localhost:${PORT}/api/upstox/login)`);
  }

  // Arms the 03:25 IST daily scheduler and refreshes immediately if missing.
  // Reconnect the feed after a successful boot refresh.
  upstoxAutoLogin.start({ refreshIfMissing: true });
  if (!upstoxToken.hasValidToken()) {
    // start() fired an async refresh; reconnect the feed once it lands.
    const _waitConnect = setInterval(() => {
      if (upstoxToken.hasValidToken()) {
        clearInterval(_waitConnect);
        try { upstoxFeed.instance.stop(); upstoxFeed.instance.start(); } catch { /* noop */ }
      }
    }, 3_000);
    if (typeof _waitConnect.unref === 'function') _waitConnect.unref();
    setTimeout(() => clearInterval(_waitConnect), 90_000);  // give up after 90s
  }

  await marketData.start();
  symbolTracker.start();
});

// ─── Graceful shutdown ────────────────────────────────────────────

function shutdown(signal) {
  console.log(`\n[Server] ${signal} — shutting down…`);
  require('./services/upstoxTokenManager').stopScheduler();
  symbolTracker.stop();
  marketData.stop();
  server.close(() => {
    console.log('[Server] HTTP server closed.');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5_000);
}

process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
  // Log but do not exit — keep the server alive
});

process.on('uncaughtException', (err) => {
  console.error('[UncaughtException]', err.message);
  console.error(err.stack);
  // Give server 1s to finish pending requests then exit
  setTimeout(() => process.exit(1), 1_000);
});

module.exports = { app, server };
