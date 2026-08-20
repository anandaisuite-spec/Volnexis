'use strict';

/**
 * user.js — /api/user/*  (profile feature)
 * ─────────────────────────────────────────────────────────────────
 * GET   /profile — full profile + computed Trading Overview +
 *                  profile-completion checklist. Find-or-creates the
 *                  Mongo user doc for the verified Firebase uid
 *                  (Firebase signups have no doc until first visit).
 * PATCH /profile — explicit allowlist of editable fields; read-only
 *                  fields in the body are silently ignored.
 * POST  /avatar  — JPG/PNG ≤ 2 MB → Server/uploads/avatars/<uid>.<ext>
 *                  (local disk; move to R2 once its API token gains
 *                  write permission), sets user.avatar.
 *
 * All routes require a verified Firebase ID token — identity comes
 * from the token, never from the request body.
 * Trading Overview is real aggregation over the Trade collection for
 * this uid — a user with no trades sees honest zeros, not placeholders.
 * ─────────────────────────────────────────────────────────────────
 */

const express = require('express');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const router  = express.Router();

const User  = require('../src/db/modules/user.module');
const Trade = require('../src/db/modules/trade.module');
const { verifyFirebaseToken } = require('../src/middleware/verifyFirebaseToken');
const { Errors } = require('../utils/errorResponse');

// Editable via PATCH — everything else on the doc is server-managed.
const EDITABLE_FIELDS = [
  'name', 'avatar', 'phone', 'bio', 'tradingStyle', 'experienceLevel',
  'notificationPrefs', 'riskPreferences', 'watchlist', 'alerts',
];

const AVATAR_DIR      = path.join(__dirname, '..', 'uploads', 'avatars');
const AVATAR_MAX_SIZE = 2 * 1024 * 1024;                       // 2 MB per mockup
const AVATAR_TYPES    = { 'image/jpeg': '.jpg', 'image/png': '.png' };

// Refresh lastLoginAt at most once per half hour — approximates
// session logins without a dedicated ping endpoint.
const LOGIN_REFRESH_MS = 30 * 60 * 1000;

// ── Helpers ───────────────────────────────────────────────────────

async function findOrCreateUser(fb) {
  let user = await User.findOne({ uid: fb.uid });
  if (!user) {
    user = await User.create({
      pk:    `USER#${fb.uid}`,
      sk:    'PROFILE',
      uid:   fb.uid,
      name:  fb.name || fb.email?.split('@')[0] || 'Trader',
      email: fb.email,
      lastLoginAt: new Date(),
    });
  } else if (!user.lastLoginAt || Date.now() - user.lastLoginAt.getTime() > LOGIN_REFRESH_MS) {
    user.lastLoginAt = new Date();
    await user.save();
  }
  return user;
}

// Which editable sections are actually filled — drives the left-card
// checklist and percent. Computed, never hardcoded.
function completionOf(u) {
  const items = [
    { key: 'profilePicture',  label: 'Profile Picture',      done: !!u.avatar },
    { key: 'personalInfo',    label: 'Personal Information', done: !!(u.name && u.bio) },
    { key: 'contactDetails',  label: 'Contact Details',      done: !!u.phone },
    { key: 'tradingPrefs',    label: 'Trading Preferences',  done: !!(u.tradingStyle && u.experienceLevel) },
  ];
  const percent = Math.round((items.filter((i) => i.done).length / items.length) * 100);
  return { items, percent };
}

// Real aggregation over this uid's Trade documents.
async function tradingOverviewOf(uid) {
  const trades = await Trade.find({ userId: uid }).lean();

  const totalTrades = trades.length;
  const closed      = trades.filter((t) => t.status === 'CLOSED');
  const wins        = closed.filter((t) => (t.pnl ?? 0) > 0).length;
  const winRate     = closed.length > 0 ? Math.round((wins / closed.length) * 10000) / 100 : null;

  // Portfolio value = current worth of OPEN positions (live LTP when the
  // symbol is in the tracked quote cache, entry price otherwise).
  const eqCache = global.equityQuoteCache ?? {};
  let portfolioValue = 0;
  for (const t of trades) {
    if (t.status !== 'OPEN') continue;
    const ltp = eqCache[t.symbol]?.ltp ?? t.entryPrice;
    portfolioValue += ltp * t.quantity;
  }
  portfolioValue = Math.round(portfolioValue * 100) / 100;

  // Favourite asset = most-traded symbol.
  let favouriteAsset = null;
  if (trades.length) {
    const counts = {};
    for (const t of trades) counts[t.symbol] = (counts[t.symbol] ?? 0) + 1;
    favouriteAsset = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  }

  return { totalTrades, winRate, portfolioValue, favouriteAsset };
}

// The response shape — read-only fields included for display,
// sensitive/internal ones (password, pk/sk) never leave the server.
function publicProfile(u) {
  return {
    uid:             u.uid,
    name:            u.name,
    username:        u.email?.split('@')[0] ?? '',   // derived; not editable
    email:           u.email,
    avatar:          u.avatar || '',
    phone:           u.phone || '',
    bio:             u.bio || '',
    tradingStyle:    u.tradingStyle || '',
    experienceLevel: u.experienceLevel || '',
    notificationPrefs: u.notificationPrefs ?? {},
    riskPreferences:   u.riskPreferences ?? {},
    watchlist:       u.watchlist ?? [],
    alerts:          u.alerts ?? [],
    subscription:    u.subscription || 'free',
    role:            u.role || 'simple',
    accountStatus:   u.accountStatus || 'active',
    memberSince:     u.createdAt,
    lastLoginAt:     u.lastLoginAt,
  };
}

async function fullPayload(user) {
  return {
    profile:    publicProfile(user),
    overview:   await tradingOverviewOf(user.uid),
    completion: completionOf(user),
  };
}

// ── GET /api/user/profile ─────────────────────────────────────────
router.get('/profile', verifyFirebaseToken, async (req, res) => {
  const user = await findOrCreateUser(req.firebaseUser);
  res.json({ success: true, data: await fullPayload(user) });
});

// ── PATCH /api/user/profile ───────────────────────────────────────
router.patch('/profile', verifyFirebaseToken, async (req, res) => {
  const user = await findOrCreateUser(req.firebaseUser);

  const updates = {};
  for (const field of EDITABLE_FIELDS) {
    if (!(field in (req.body ?? {}))) continue;
    const v = req.body[field];

    if (['name', 'avatar', 'phone', 'bio', 'tradingStyle', 'experienceLevel'].includes(field)) {
      if (typeof v !== 'string') continue;
      const max = field === 'bio' ? 500 : 200;
      updates[field] = v.trim().slice(0, max);
    } else if (field === 'notificationPrefs' || field === 'riskPreferences') {
      if (v && typeof v === 'object' && !Array.isArray(v)) updates[field] = v;
    } else if (field === 'watchlist' || field === 'alerts') {
      if (Array.isArray(v)) updates[field] = v;
    }
  }
  // Name may not be blanked (schema requires it).
  if ('name' in updates && !updates.name) delete updates.name;

  // Everything NOT in EDITABLE_FIELDS (email, uid, subscription, role,
  // aiIds, accountStatus, lastLoginAt, createdAt, pk/sk, password…)
  // is silently ignored per contract — no error, no write.
  Object.assign(user, updates);
  await user.save();

  res.json({ success: true, data: await fullPayload(user) });
});

// ── POST /api/user/avatar ─────────────────────────────────────────
const uploadMw = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: AVATAR_MAX_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (AVATAR_TYPES[file.mimetype]) return cb(null, true);
    cb(new Error('Only JPG or PNG images are allowed'));
  },
});

router.post('/avatar', verifyFirebaseToken, (req, res) => {
  uploadMw.single('file')(req, res, async (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Image too large — 2 MB max' : err.message;
      return Errors.badRequest(res, msg);
    }
    if (!req.file) return Errors.badRequest(res, 'No image provided (field name must be "file")');

    const user = await findOrCreateUser(req.firebaseUser);
    const ext  = AVATAR_TYPES[req.file.mimetype];

    fs.mkdirSync(AVATAR_DIR, { recursive: true });
    // One avatar per user — remove a stale file with the other extension.
    for (const other of Object.values(AVATAR_TYPES)) {
      if (other !== ext) {
        try { fs.unlinkSync(path.join(AVATAR_DIR, `${user.uid}${other}`)); } catch { /* none */ }
      }
    }
    fs.writeFileSync(path.join(AVATAR_DIR, `${user.uid}${ext}`), req.file.buffer);

    // Cache-buster so the browser refetches after replacement.
    user.avatar = `/uploads/avatars/${user.uid}${ext}?v=${Date.now()}`;
    await user.save();

    res.status(201).json({ success: true, data: await fullPayload(user) });
  });
});

module.exports = router;
