'use strict';

const express        = require('express');
const router         = express.Router();
const ChatSession    = require('../src/db/modules/chatSession.module');
const { Errors }     = require('../utils/errorResponse');

// ── POST /api/chat/session — create or retrieve a session by sessionId ──
router.post('/session', async (req, res) => {
  try {
    const { sessionId, symbol, firstMessage } = req.body;
    if (!sessionId || !symbol) {
      return Errors.badRequest(res, 'sessionId and symbol are required');
    }

    // Return existing session if already created for this tab
    const existing = await ChatSession.findOne({ sessionId });
    if (existing) return res.json({ success: true, sessionId: existing.sessionId, _id: existing._id, title: existing.title });

    const sym   = String(symbol).toUpperCase().trim();
    const title = firstMessage
      ? `${sym} · ${firstMessage.slice(0, 38)}${firstMessage.length > 38 ? '…' : ''}`
      : `${sym} · ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`;

    const session = await ChatSession.create({ sessionId, symbol: sym, title, messages: [] });
    res.status(201).json({ success: true, sessionId: session.sessionId, _id: session._id, title: session.title });
  } catch (err) {
    if (err.code === 11000) {
      const s = await ChatSession.findOne({ sessionId: req.body.sessionId });
      return res.json({ success: true, sessionId: s?.sessionId, _id: s?._id, title: s?.title });
    }
    Errors.serverError(res, 'Failed to create session', err.message);
  }
});

// ── GET /api/chat/sessions — all sessions today (no symbol filter, legacy) ──
router.get('/sessions', async (req, res) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const sessions = await ChatSession.find({ createdAt: { $gte: todayStart } })
      .select('sessionId title symbol createdAt updatedAt messages')
      .sort({ updatedAt: -1 })
      .limit(30);
    res.json(sessions);
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// ── GET /api/chat/sessions/:symbol — sessions for a specific symbol ──
router.get('/sessions/:symbol', async (req, res) => {
  try {
    const sym      = req.params.symbol.toUpperCase();
    const sessions = await ChatSession.find({ symbol: sym })
      .select('sessionId title createdAt updatedAt messages')
      .sort({ updatedAt: -1 })
      .limit(20);
    res.json(sessions);
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// ── GET /api/chat/session/:sessionId — load full session by sessionId ──
router.get('/session/:sessionId', async (req, res) => {
  try {
    const session = await ChatSession.findOne({ sessionId: req.params.sessionId });
    if (!session) return Errors.notFound(res, 'Session not found');
    res.json(session);
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// ── PUT /api/chat/session/:sessionId — replace full messages array + reset TTL ──
router.put('/session/:sessionId', async (req, res) => {
  try {
    const { messages } = req.body;
    const session = await ChatSession.findOneAndUpdate(
      { sessionId: req.params.sessionId },
      {
        messages,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      { returnDocument: 'after' },
    );
    if (!session) return Errors.notFound(res, 'Session not found');
    res.json({ success: true });
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// ── Legacy routes kept for backward compatibility ──────────────────

// GET /api/chat/sessions (all, by MongoDB _id) is above.

// GET session by MongoDB _id
router.get('/sessions/id/:id', async (req, res) => {
  try {
    const session = await ChatSession.findById(req.params.id);
    if (!session) return Errors.notFound(res, 'Session not found');
    res.json(session);
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// POST create session (legacy — no sessionId)
router.post('/sessions', async (req, res) => {
  try {
    const { symbol, title, messages } = req.body;
    const session = await ChatSession.create({
      userId:   'default',
      symbol:   symbol || null,
      title:    title || (symbol ? `${symbol} Analysis` : 'New Chat'),
      messages: messages || [],
    });
    res.status(201).json(session);
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// PATCH append message (legacy)
router.patch('/sessions/:id/message', async (req, res) => {
  try {
    const { role, content } = req.body;
    const session = await ChatSession.findByIdAndUpdate(
      req.params.id,
      { $push: { messages: { role, content } } },
      { returnDocument: 'after' },
    );
    if (!session) return Errors.notFound(res, 'Session not found');
    res.json(session);
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

// DELETE session
router.delete('/sessions/:id', async (req, res) => {
  try {
    await ChatSession.findByIdAndDelete(req.params.id);
    res.json({ message: 'Session deleted' });
  } catch (err) {
    Errors.serverError(res, 'Operation failed', err.message);
  }
});

module.exports = router;
