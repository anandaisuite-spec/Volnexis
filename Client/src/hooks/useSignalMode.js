'use client';

/**
 * useSignalMode — the single shared source of truth for the user's
 * beginner/advanced signal experience across surfaces.
 *
 * The full /ai-visual page owns the choice (its blur-gate modal is the
 * only place a level is *picked*). This hook keeps that choice available
 * everywhere else — notably the FloatingChat popout — without prop-
 * drilling or a new React context:
 *
 *   • In-session choice   → mirrored to localStorage ('volnexis_signal_mode')
 *                           so any surface reads it instantly, and a custom
 *                           'volnexis:signalmode' event propagates it within
 *                           the same tab (the native 'storage' event only
 *                           fires in *other* tabs).
 *   • Across reloads      → server profile (User.experienceLevel) is the
 *                           durable truth; we seed from it when localStorage
 *                           is empty (first visit / guest cleared storage).
 *
 * Returned mode is always 'beginner' | 'advanced'.
 */

import { useCallback, useEffect, useState } from 'react';
import { getIdToken } from '@/services/authService';

const KEY   = 'volnexis_signal_mode';
const EVENT = 'volnexis:signalmode';

function _readStored() {
  if (typeof window === 'undefined') return null;
  try {
    const v = localStorage.getItem(KEY);
    return v === 'beginner' || v === 'advanced' ? v : null;
  } catch {
    return null;
  }
}

/**
 * @param {object}  [opts]
 * @param {boolean} [opts.seedFromProfile=true]  When no in-session choice
 *   exists, fetch the profile once to recover the durable level. The full
 *   page seeds; the popout can rely on the page's mirror but still seeds
 *   defensively so a popout-first visit isn't stuck on beginner.
 */
export function useSignalMode({ seedFromProfile = true } = {}) {
  const [mode, setModeState] = useState(() => _readStored() || 'beginner');

  // Stay in sync with changes from any surface (same tab via custom event,
  // other tabs via native storage event).
  useEffect(() => {
    const sync = () => {
      const v = _readStored();
      if (v) setModeState(v);
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Seed from the durable profile only when there's no in-session choice yet.
  useEffect(() => {
    if (!seedFromProfile) return;
    if (_readStored()) return; // an explicit choice already exists — respect it
    let cancelled = false;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) return; // guest — keep default, no fetch
        const res  = await fetch('/api/user/profile', { headers: { Authorization: `Bearer ${token}` } });
        const json = await res.json().catch(() => null);
        const lvl  = json?.data?.profile?.experienceLevel;
        if (!cancelled && lvl && !_readStored()) {
          setModeState(lvl.toLowerCase() === 'beginner' ? 'beginner' : 'advanced');
        }
      } catch { /* keep default */ }
    })();
    return () => { cancelled = true; };
  }, [seedFromProfile]);

  /**
   * Set the mode for this visit, mirror it for every other surface, and
   * (when signed in) persist it durably to the profile. Guests get the
   * in-session mode only — the PATCH needs a verified Firebase token.
   */
  const setMode = useCallback((m) => {
    const next = m === 'advanced' ? 'advanced' : 'beginner';
    setModeState(next);
    try {
      localStorage.setItem(KEY, next);
      window.dispatchEvent(new Event(EVENT)); // notify same-tab listeners
    } catch { /* storage unavailable — in-memory choice still works */ }

    (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        await fetch('/api/user/profile', {
          method:  'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body:    JSON.stringify({ experienceLevel: next === 'advanced' ? 'Advanced' : 'Beginner' }),
        });
      } catch { /* profile sync is best-effort; the visit still works */ }
    })();
  }, []);

  return { mode, setMode };
}
