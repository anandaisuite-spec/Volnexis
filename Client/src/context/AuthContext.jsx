'use client';

/**
 * AuthContext.jsx
 * ─────────────────────────────────────────────────────────────────
 * Session state backed by Firebase Authentication.
 *
 * Firebase's onAuthStateChanged is the source of truth (survives
 * refreshes via Firebase's own persistence). The signed-in user is
 * mirrored to localStorage 'volnexis_user' in the same shape as
 * before ({ uid, name, email }) so every existing consumer —
 * chat-log, ai-visual, WebSocketContext, popout-chat,
 * chatLogService — keeps working unchanged.
 *
 * Exposed API is unchanged: { user, loading, saveUser, logout }.
 * ─────────────────────────────────────────────────────────────────
 */

import { createContext, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { onAuthStateChanged } from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from '@/lib/firebase';
import { logoutUser } from '@/services/authService';

const AuthContext = createContext(null);

const STORAGE_KEY = 'volnexis_user';

function _mirrorToStorage(user) {
  try {
    if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    else      localStorage.removeItem(STORAGE_KEY);
  } catch { /* storage unavailable — session still works in-memory */ }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    if (!isFirebaseConfigured) {
      // Firebase keys not pasted into .env.local yet — behave as signed out,
      // don't crash the app shell.
      _mirrorToStorage(null);
      setLoading(false);
      return;
    }

    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        const appUser = {
          uid:   fbUser.uid,
          name:  fbUser.displayName || fbUser.email?.split('@')[0] || 'Trader',
          email: fbUser.email,
        };
        setUser(appUser);
        _mirrorToStorage(appUser);
      } else {
        setUser(null);
        _mirrorToStorage(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Called by LoginModal right after a successful sign-in/up so the UI
  // updates immediately (onAuthStateChanged confirms shortly after).
  const saveUser = (userData) => {
    setUser(userData);
    _mirrorToStorage(userData);
  };

  const logout = async () => {
    await logoutUser();          // Firebase signOut (no-op if unconfigured)
    setUser(null);
    _mirrorToStorage(null);
    router.push('/');
  };

  return (
    <AuthContext.Provider value={{ user, loading, saveUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
