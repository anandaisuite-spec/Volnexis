'use strict';

/**
 * firebaseAdmin.js
 * ─────────────────────────────────────────────────────────────────
 * Firebase Admin SDK initialization — used to verify ID tokens sent
 * by the client (Authorization: Bearer <token>).
 *
 * Credentials come from Server/.env (service account):
 *   FIREBASE_PROJECT_ID    — Firebase console → Project settings
 *   FIREBASE_CLIENT_EMAIL  — from the downloaded service-account JSON
 *   FIREBASE_PRIVATE_KEY   — same JSON; keep the quotes, \n stays escaped
 *
 * Until those are filled in, isConfigured() is false and dependent
 * endpoints return 503 instead of crashing.
 * ─────────────────────────────────────────────────────────────────
 */

// firebase-admin v14 is modular — the legacy require('firebase-admin').credential
// namespace no longer exists; cert()/initializeApp()/getAuth() live in submodules.
const { cert, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

let _app         = null;
let _initError   = null;

function isConfigured() {
  return !!(
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  );
}

function _init() {
  if (_app || _initError) return;
  try {
    _app = initializeApp({
      credential: cert({
        projectId:   process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        // .env stores newlines as literal \n — restore them for the PEM key.
        privateKey:  process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
    console.log('[FirebaseAdmin] Initialized for project', process.env.FIREBASE_PROJECT_ID);
  } catch (err) {
    _initError = err;
    console.error('[FirebaseAdmin] Initialization failed:', err.message);
  }
}

/** Returns the Auth instance, or null when not configured / init failed. */
function getAdminAuth() {
  if (!isConfigured()) return null;
  _init();
  return _app ? getAuth(_app) : null;
}

module.exports = { getAdminAuth, isConfigured };
