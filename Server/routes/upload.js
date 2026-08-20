'use strict';

/**
 * upload.js — POST /api/upload
 * ─────────────────────────────────────────────────────────────────
 * Media upload to Cloudflare R2 (avatars, covers, gallery).
 * Requires a signed-in user (Firebase ID token) — anonymous uploads
 * are rejected. Images only, 5 MB cap.
 *
 * 503 when R2 isn't configured (per the .env contract) — never crashes.
 * ─────────────────────────────────────────────────────────────────
 */

const express = require('express');
const multer  = require('multer');
const router  = express.Router();
const r2      = require('../services/r2Storage');
const { verifyFirebaseToken } = require('../src/middleware/verifyFirebaseToken');
const { Errors } = require('../utils/errorResponse');

const MAX_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED  = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const uploadMw = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: MAX_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED.has(file.mimetype)) return cb(null, true);
    cb(new Error('Only JPEG, PNG, WebP or GIF images are allowed'));
  },
});

// POST /api/upload  (multipart/form-data, field name: "file", optional "folder")
router.post('/', verifyFirebaseToken, (req, res) => {
  if (!r2.isConfigured()) {
    return res.status(503).json({ success: false, message: 'Media storage is not configured' });
  }

  uploadMw.single('file')(req, res, async (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File too large — 5 MB max' : err.message;
      return Errors.badRequest(res, msg);
    }
    if (!req.file) return Errors.badRequest(res, 'No file provided (field name must be "file")');

    try {
      // Scope keys per user so uploads are attributable and non-colliding.
      const folder = `media/${req.firebaseUser.uid}`;
      const { key, bucket } = await r2.uploadBuffer({
        folder,
        originalName: req.file.originalname,
        buffer:       req.file.buffer,
        contentType:  req.file.mimetype,
      });
      res.status(201).json({ success: true, data: { key, bucket } });
    } catch (e) {
      res.status(e.statusCode || 500).json({ success: false, message: e.message || 'Upload failed' });
    }
  });
});

module.exports = router;
