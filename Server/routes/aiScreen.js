/**
 * routes/aiScreen.js
 * ─────────────────────────────────────────────────────────────────
 * POST /api/analyze-screen
 *
 * Body: { text?: string, image?: string (base64 data URL or raw base64) }
 * Response: { reply: string }
 * ─────────────────────────────────────────────────────────────────
 */

'use strict';

const express      = require('express');
const geminiVision = require('../services/geminiVisionService');
const { Errors }   = require('../utils/errorResponse');

const router = express.Router();

// ─── POST /api/analyze-screen ─────────────────────────────────────

router.post('/analyze-screen', async (req, res) => {
  const { text, image } = req.body ?? {};

  if (!text && !image) {
    return Errors.badRequest(res, 'Provide at least one of: text, image.');
  }

  try {
    const reply = await geminiVision.analyzeScreen(text ?? '', image ?? '');
    return res.json({ reply });
  } catch (err) {
    console.error('[aiScreen] Gemini error:', err.message);
    return Errors.serverError(res, 'AI analysis failed', err.message);
  }
});

module.exports = router;
