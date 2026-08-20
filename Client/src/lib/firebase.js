'use client';

/**
 * firebase.js
 * ─────────────────────────────────────────────────────────────────
 * Firebase client initialization. Config comes from Client/.env.local
 * (NEXT_PUBLIC_FIREBASE_* — paste from Firebase console → Project
 * settings → General → Your apps → SDK setup and configuration).
 *
 * If the config isn't filled in yet, `isFirebaseConfigured` is false
 * and auth calls surface a clear setup message instead of crashing.
 * ─────────────────────────────────────────────────────────────────
 */

import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';

const firebaseConfig = {
  apiKey:            process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain:        process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId:         process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket:     process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId:             process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured =
  !!firebaseConfig.apiKey && !!firebaseConfig.authDomain && !!firebaseConfig.projectId;

let _auth = null;

export function getFirebaseAuth() {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase is not configured yet — paste your NEXT_PUBLIC_FIREBASE_* values into Client/.env.local and restart the dev server.',
    );
  }
  if (!_auth) {
    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    _auth = getAuth(app);
  }
  return _auth;
}

export const googleProvider = new GoogleAuthProvider();
