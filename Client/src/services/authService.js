'use client';

/**
 * authService.js
 * ─────────────────────────────────────────────────────────────────
 * Auth backed by Firebase Authentication (email/password + Google).
 * Keeps the same exported names and user shape ({ uid, name, email })
 * the rest of the app has always used, so consumers are unchanged.
 *
 * Signup is gated by Cloudflare Turnstile: the widget token is
 * verified server-side (POST /api/auth/verify-turnstile) before the
 * Firebase account is created.
 * ─────────────────────────────────────────────────────────────────
 */

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  signOut,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { getFirebaseAuth, googleProvider } from '@/lib/firebase';

// Firebase error codes → messages a human can act on.
const ERROR_MESSAGES = {
  'auth/email-already-in-use':  'Email already registered — try signing in instead.',
  'auth/invalid-email':         'That email address doesn’t look valid.',
  'auth/weak-password':         'Password is too weak — use at least 6 characters.',
  'auth/user-not-found':        'Invalid email or password',
  'auth/wrong-password':        'Invalid email or password',
  'auth/invalid-credential':    'Invalid email or password',
  'auth/too-many-requests':     'Too many attempts — please wait a moment and try again.',
  'auth/popup-closed-by-user':  'Google sign-in was cancelled.',
  'auth/popup-blocked':         'Your browser blocked the Google sign-in popup — allow popups and retry.',
  'auth/network-request-failed':'Network error — check your connection and try again.',
};

function _friendly(err) {
  const mapped = ERROR_MESSAGES[err?.code];
  const e = new Error(mapped || err?.message || 'Authentication failed');
  e.code = err?.code;
  return e;
}

// The app-wide user shape (uid keys chat logs / AI history / WS identity).
function _toAppUser(fbUser) {
  return {
    uid:   fbUser.uid,
    name:  fbUser.displayName || fbUser.email?.split('@')[0] || 'Trader',
    email: fbUser.email,
  };
}

/**
 * Verifies a Cloudflare Turnstile token server-side.
 * Throws if verification fails; resolves silently on success.
 */
export const verifyTurnstile = async (token) => {
  const res = await fetch('/api/auth/verify-turnstile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json.message || 'CAPTCHA verification failed — please try again.');
  }
};

/**
 * Creates a Firebase account (email/password) and sets the display name.
 * `turnstileToken` (when provided) is verified server-side first.
 */
export const registerUser = async ({ name, email, password, turnstileToken }) => {
  if (turnstileToken) await verifyTurnstile(turnstileToken);
  try {
    const auth = getFirebaseAuth();
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name?.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
    return _toAppUser({ ...cred.user, displayName: name?.trim() || cred.user.displayName });
  } catch (err) {
    throw _friendly(err);
  }
};

/**
 * Signs in with email/password.
 * `remember` — local persistence survives browser restarts; session
 * persistence signs the user out when the tab is closed.
 */
export const loginUser = async ({ email, password, remember = true }) => {
  try {
    const auth = getFirebaseAuth();
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return _toAppUser(cred.user);
  } catch (err) {
    throw _friendly(err);
  }
};

/**
 * Sends Firebase's built-in password-reset email. Resolves silently on
 * success (Firebase may also resolve for unknown emails to prevent
 * account enumeration).
 */
export const sendPasswordReset = async (email) => {
  try {
    const auth = getFirebaseAuth();
    await sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    throw _friendly(err);
  }
};

/** Signs in (or signs up) with Google via popup. */
export const signInWithGoogle = async () => {
  try {
    const auth = getFirebaseAuth();
    const cred = await signInWithPopup(auth, googleProvider);
    return _toAppUser(cred.user);
  } catch (err) {
    throw _friendly(err);
  }
};

/** Signs the current user out of Firebase. */
export const logoutUser = async () => {
  try {
    const auth = getFirebaseAuth();
    await signOut(auth);
  } catch {
    // Already signed out / not configured — nothing to do.
  }
};

/**
 * Returns the current Firebase ID token (or null when signed out).
 * Use as `Authorization: Bearer <token>` for protected API calls.
 */
export const getIdToken = async () => {
  try {
    const auth = getFirebaseAuth();
    return (await auth.currentUser?.getIdToken()) ?? null;
  } catch {
    return null;
  }
};
