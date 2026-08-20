'use strict';

/**
 * verifyFirebaseToken.js
 * ─────────────────────────────────────────────────────────────────
 * Express middleware: verifies the Firebase ID token from
 * `Authorization: Bearer <token>` and attaches the verified identity
 * as req.firebaseUser = { uid, email, name }.
 *
 * 401 — missing/invalid/expired token
 * 503 — Firebase Admin not configured yet (FIREBASE_* not in .env)
 * ─────────────────────────────────────────────────────────────────
 */

const { getAdminAuth, isConfigured } = require('../config/firebaseAdmin');

async function verifyFirebaseToken(req, res, next) {
  if (!isConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'Firebase Admin is not configured — add FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY to Server/.env',
    });
  }

  const header = req.headers.authorization || '';
  const token  = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ success: false, message: 'Sign-in required' });
  }

  try {
    const auth    = getAdminAuth();
    const decoded = await auth.verifyIdToken(token);
    req.firebaseUser = {
      uid:   decoded.uid,
      email: decoded.email ?? null,
      name:  decoded.name  ?? null,
    };
    next();
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired session — please sign in again' });
  }
}

module.exports = { verifyFirebaseToken };
