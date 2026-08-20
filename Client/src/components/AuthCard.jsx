'use client';

/**
 * AuthCard.jsx — the ONE auth UI for the whole app.
 * ─────────────────────────────────────────────────────────────────
 * Two-panel card whose panels SWAP SIDES with a sliding animation:
 *   Sign Up  → form LEFT,  marketing panel RIGHT
 *   Sign In  → form RIGHT, marketing panel LEFT
 * Both panels stay mounted and animate transform/clip-path (pure CSS
 * — no animation library exists in this project). The diagonal seam
 * keeps the same visual lean (top edge further right than bottom) in
 * both orientations. Marketing content never changes — only its side.
 *
 * Defaults to Sign Up; /signin passes initialMode="signin". Used by
 * /signin, /signup and LoginModal — do not fork this UI.
 *
 * Real wiring only: Firebase email/password + Google popup, Firebase
 * password-reset email, "Remember me" → Firebase persistence mode.
 * The Cloudflare Turnstile widget on Create Account is REAL — site
 * key from NEXT_PUBLIC_TURNSTILE_SITE_KEY; the token is verified
 * server-side (POST /api/auth/verify-turnstile, body { token },
 * proxied to :3001 by next.config.mjs) inside registerUser() before
 * the Firebase account is created. Tokens are single-use, so the one
 * server verification happens at submit; the widget's own completion
 * gates the Create Account button.
 * ─────────────────────────────────────────────────────────────────
 */

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Mail, Lock, Eye, EyeOff, User, ArrowRight, TrendingUp, ShieldCheck, Zap,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  loginUser, registerUser, signInWithGoogle, sendPasswordReset,
} from '@/services/authService';

const GRADIENT  = 'linear-gradient(90deg, #1E9BFF 0%, #7C5CFF 100%)';
const LINK_BLUE = '#2F7DFF';
const EMAIL_RE  = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

const GoogleMark = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.96 10.96 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
  </svg>
);

// Decorative candlestick / curve illustration for the marketing panel.
const ChartArt = () => (
  <svg
    viewBox="0 0 420 520" fill="none" aria-hidden="true"
    style={{ position: 'absolute', right: -40, top: 0, height: '100%', opacity: 0.5, pointerEvents: 'none' }}
  >
    <defs>
      <linearGradient id="acCandle" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#35C2FF" /><stop offset="1" stopColor="#7C5CFF" />
      </linearGradient>
      <linearGradient id="acBarFade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#24407A" stopOpacity="0.9" /><stop offset="1" stopColor="#101A33" stopOpacity="0.2" />
      </linearGradient>
      <filter id="acGlow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="6" />
      </filter>
    </defs>

    <rect x="252" y="360" width="26" height="150" fill="url(#acBarFade)" />
    <rect x="292" y="320" width="26" height="190" fill="url(#acBarFade)" />
    <rect x="332" y="270" width="26" height="240" fill="url(#acBarFade)" />
    <rect x="372" y="220" width="26" height="290" fill="url(#acBarFade)" />

    {[
      { x: 210, y: 300, h: 56, w: 16 },
      { x: 244, y: 250, h: 64, w: 16 },
      { x: 278, y: 210, h: 58, w: 16 },
      { x: 312, y: 150, h: 74, w: 18 },
      { x: 348, y: 96,  h: 66, w: 18 },
      { x: 384, y: 40,  h: 80, w: 18 },
    ].map((c, i) => (
      <g key={i}>
        <line x1={c.x + c.w / 2} y1={c.y - 26} x2={c.x + c.w / 2} y2={c.y + c.h + 26} stroke="#3E7DFF" strokeWidth="2.5" opacity="0.8" />
        <rect x={c.x} y={c.y} width={c.w} height={c.h} rx="3" fill="url(#acCandle)" filter="url(#acGlow)" opacity="0.55" />
        <rect x={c.x} y={c.y} width={c.w} height={c.h} rx="3" fill="url(#acCandle)" />
      </g>
    ))}

    <path d="M -10 470 C 90 460, 150 430, 205 370 S 300 240, 345 185 S 405 90, 425 60"
      stroke="#35C2FF" strokeWidth="3" filter="url(#acGlow)" opacity="0.7" />
    <path d="M -10 470 C 90 460, 150 430, 205 370 S 300 240, 345 185 S 405 90, 425 60"
      stroke="#5FD1FF" strokeWidth="2" />
    <path d="M 40 560 C 160 470, 330 440, 460 470" stroke="#7C5CFF" strokeWidth="3" filter="url(#acGlow)" opacity="0.8" />
    <circle cx="118" cy="512" r="2.5" fill="#8FB6FF" opacity="0.8" />
    <circle cx="70" cy="420" r="2" fill="#5FD1FF" opacity="0.6" />
    <circle cx="180" cy="140" r="2" fill="#9F8CFF" opacity="0.7" />
    <circle cx="240" cy="80" r="2.5" fill="#5FD1FF" opacity="0.5" />
  </svg>
);

const FEATURES = [
  { Icon: TrendingUp, color: '#4DA6FF', title: 'AI-Powered Insights',
    desc: 'Get real-time market analysis and intelligent trading signals.' },
  { Icon: ShieldCheck, color: '#35C2FF', title: 'Secure & Reliable',
    desc: 'Bank-level security to protect your data and investments.' },
  { Icon: Zap, color: '#7C5CFF', title: 'Trade Smarter',
    desc: 'Advanced tools and real-time data to help you stay ahead.' },
];

export default function AuthCard({ initialMode = 'signup', onSuccess }) {
  const router = useRouter();
  const { saveUser } = useAuth();

  // Sign-up-first: anything that isn't explicitly "signin" opens on Sign Up.
  const [mode, setMode] = useState(initialMode === 'signin' ? 'signin' : 'signup');
  const signup = mode === 'signup';

  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [showPw, setShowPw]           = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [remember, setRemember]       = useState(true);
  const [agreeTerms, setAgreeTerms]   = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError]             = useState('');
  const [notice, setNotice]           = useState('');
  const [loading, setLoading]         = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resetSending, setResetSending]   = useState(false);
  const [focused, setFocused]         = useState(null);

  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef(null);
  const widgetIdRef  = useRef(null);

  const clearMessages = () => { setError(''); setNotice(''); setFieldErrors({}); };

  const switchMode = (next) => {
    if (next === mode) return;
    clearMessages();
    setFocused(null);
    setMode(next);
  };

  // ── Cloudflare Turnstile — real CAPTCHA gate on account creation ──
  useEffect(() => {
    if (mode !== 'signup' || !TURNSTILE_SITE_KEY) return;

    const renderWidget = () => {
      if (!turnstileRef.current || widgetIdRef.current !== null) return;
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey:            TURNSTILE_SITE_KEY,
        theme:              'light',
        'expired-callback': () => setTurnstileToken(''),
        callback:           (token) => setTurnstileToken(token),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      let script = document.querySelector(`script[src="${TURNSTILE_SRC}"]`);
      if (!script) {
        script = document.createElement('script');
        script.src   = TURNSTILE_SRC;
        script.async = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderWidget);
    }

    return () => {
      if (widgetIdRef.current !== null && window.turnstile) {
        try { window.turnstile.remove(widgetIdRef.current); } catch { /* gone */ }
      }
      widgetIdRef.current = null;
      setTurnstileToken('');
    };
  }, [mode]);

  const resetTurnstile = () => {
    // Tokens are single-use — reset the widget after a failed submit.
    if (widgetIdRef.current !== null && window.turnstile) {
      try { window.turnstile.reset(widgetIdRef.current); } catch { /* gone */ }
      setTurnstileToken('');
    }
  };

  // ── Validation ────────────────────────────────────────────────────
  const validate = () => {
    const errs = {};
    if (signup && !form.name.trim())            errs.name = 'Full name is required';
    if (!form.email.trim())                     errs.email = 'Email is required';
    else if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Enter a valid email address';
    if (!form.password)                         errs.password = 'Password is required';
    else if (signup && form.password.length < 6) errs.password = 'Use at least 6 characters';
    if (signup && form.confirm !== form.password) errs.confirm = 'Passwords don’t match';
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // ── Actions ───────────────────────────────────────────────────────
  const finishAuth = (userData) => {
    saveUser(userData);
    onSuccess?.();
    router.push('/dashboard');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    clearMessages();
    if (!validate()) return;

    if (signup) {
      if (!agreeTerms) {
        setError('Please agree to the Terms of Service to continue');
        return;
      }
      if (TURNSTILE_SITE_KEY && !turnstileToken) {
        setError('Please complete the “Verify you are human” check below');
        return;
      }
    }

    setLoading(true);
    try {
      // registerUser() verifies the Turnstile token against
      // POST /api/auth/verify-turnstile before creating the account.
      const userData = signup
        ? await registerUser({ name: form.name, email: form.email, password: form.password, turnstileToken })
        : await loginUser({ email: form.email, password: form.password, remember });
      finishAuth(userData);
    } catch (err) {
      setError(err.message || 'Authentication failed — please try again.');
      if (signup) resetTurnstile();
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    clearMessages();
    setGoogleLoading(true);
    try {
      finishAuth(await signInWithGoogle());
    } catch (err) {
      setError(err.message || 'Google sign-in failed — please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    clearMessages();
    if (!form.email.trim() || !EMAIL_RE.test(form.email.trim())) {
      setFieldErrors({ email: 'Enter your email above first, then tap “Forgot password?”' });
      return;
    }
    setResetSending(true);
    try {
      await sendPasswordReset(form.email);
      setNotice(`Password reset email sent to ${form.email.trim()} — check your inbox.`);
    } catch (err) {
      setError(err.message || 'Couldn’t send the reset email — please try again.');
    } finally {
      setResetSending(false);
    }
  };

  // ── Form building blocks (compact sizing for the 760px card) ─────
  const setField = (field) => (e) => {
    const value = e.target.value;
    setForm(p => ({ ...p, [field]: value }));
    setFieldErrors(p => ({ ...p, [field]: '' }));
    setError('');
  };

  const inputWrap = { position: 'relative', marginTop: 8 };
  const inputStyle = (field, hasTrailingIcon) => ({
    width: '100%', boxSizing: 'border-box',
    background: '#FFFFFF',
    border: `1px solid ${focused === field ? '#1E9BFF' : '#E2E7F0'}`,
    borderRadius: 9,
    padding: `10px ${hasTrailingIcon ? 36 : 12}px 10px 34px`,
    color: '#0F172A', fontSize: 13, outline: 'none',
    boxShadow: '0 2px 6px rgba(15,23,42,0.03)',
  });
  const prefixIcon = { position: 'absolute', left: 11, top: 20, pointerEvents: 'none' };
  const eyeBtn = {
    position: 'absolute', right: 8, top: 9, background: 'none', border: 'none',
    padding: 4, cursor: 'pointer', color: '#94A3B8', display: 'grid', placeContent: 'center',
  };
  const fieldErr = (msg) => msg && (
    <p style={{ margin: '4px 0 0 4px', fontSize: 11, color: '#E5484D' }}>{msg}</p>
  );

  const messages = (
    <>
      {error && (
        <p style={{
          margin: '8px 0 0', fontSize: 11.5, color: '#D93036',
          background: 'rgba(229,72,77,0.08)', border: '1px solid rgba(229,72,77,0.22)',
          borderRadius: 8, padding: '6px 9px', textAlign: 'center',
        }}>
          {error}
        </p>
      )}
      {notice && (
        <p style={{
          margin: '8px 0 0', fontSize: 11.5, color: '#18794E',
          background: 'rgba(24,121,78,0.08)', border: '1px solid rgba(24,121,78,0.22)',
          borderRadius: 8, padding: '6px 9px', textAlign: 'center',
        }}>
          {notice}
        </p>
      )}
    </>
  );

  // Create Account stays disabled until the terms are accepted AND the
  // real Turnstile widget has produced a token (when a site key exists).
  const submitDisabled = loading ||
    (signup && (!agreeTerms || (TURNSTILE_SITE_KEY && !turnstileToken)));

  const submitBtn = (label) => (
    <button
      type="submit"
      disabled={submitDisabled}
      style={{
        width: '100%', marginTop: 10, padding: '11px 0',
        background: loading ? '#4B5563' : GRADIENT,
        border: 'none', borderRadius: 9, color: '#fff',
        fontSize: 13.5, fontWeight: 700,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        cursor: submitDisabled ? 'not-allowed' : 'pointer',
        opacity: !loading && submitDisabled ? 0.55 : 1,
        boxShadow: submitDisabled ? 'none' : '0 9px 20px rgba(62,120,255,0.32)',
        transition: 'opacity 0.2s, box-shadow 0.2s',
      }}
    >
      {loading ? 'Please wait…' : <>{label} <ArrowRight size={14} /></>}
    </button>
  );

  const googleRow = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, margin: '9px 0 7px' }}>
        <div style={{ flex: 1, height: 1, background: '#E2E7F0' }} />
        <span style={{ fontSize: 11, color: '#64748B', whiteSpace: 'nowrap' }}>or continue with</span>
        <div style={{ flex: 1, height: 1, background: '#E2E7F0' }} />
      </div>
      <button
        type="button"
        onClick={handleGoogle}
        disabled={googleLoading || loading}
        style={{
          width: '100%', padding: '10px 0',
          background: '#FFFFFF', border: '1px solid #E2E7F0', borderRadius: 9,
          color: '#0F172A', fontSize: 13, fontWeight: 600,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9,
          cursor: googleLoading || loading ? 'not-allowed' : 'pointer',
          opacity: googleLoading ? 0.6 : 1,
          boxShadow: '0 2px 6px rgba(15,23,42,0.04)',
          transition: 'border-color 0.2s, opacity 0.2s',
        }}
      >
        <GoogleMark /> Continue with Google
      </button>
    </>
  );

  const inertLink = (label, tooltip) => (
    <span title={tooltip} style={{ color: LINK_BLUE, cursor: 'not-allowed' }}>{label}</span>
  );

  const toggleLink = (question, label, next) => (
    <p style={{ textAlign: 'center', fontSize: 12, color: '#64748B', marginTop: 9, marginBottom: 0 }}>
      {question}{' '}
      <button
        type="button"
        onClick={() => switchMode(next)}
        style={{
          background: 'none', border: 'none', padding: 0,
          color: LINK_BLUE, fontWeight: 700, fontSize: 12, cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', gap: 4, verticalAlign: 'middle',
        }}
      >
        {label} <ArrowRight size={12} />
      </button>
    </p>
  );

  const avatar = (
    <div style={{
      width: 54, height: 54, borderRadius: '50%', margin: '0 auto 8px',
      border: '1px dashed #D9DEF3', display: 'grid', placeContent: 'center', position: 'relative',
    }}>
      <span style={{ position: 'absolute', top: 2, right: 7, width: 4, height: 4, borderRadius: '50%', background: '#C9CFF2' }} />
      <div style={{
        width: 42, height: 42, borderRadius: '50%',
        background: '#F5F6FE', border: '1px solid #E7EAF9',
        display: 'grid', placeContent: 'center',
        boxShadow: '0 5px 14px rgba(110,123,255,0.14)',
      }}>
        {signup
          ? <User size={18} color="#6E7BFF" strokeWidth={2} />
          : <Lock size={17} color="#3E7DFF" strokeWidth={2.1} />}
      </div>
    </div>
  );

  return (
    <div className={`ac-root ${signup ? 'is-signup' : 'is-signin'}`}>
      <style>{`
        .ac-root {
          position: relative; width: 100%; max-width: 760px; height: 616px;
          border-radius: 20px; overflow: hidden; background: #F4F6FB;
          box-shadow: 0 24px 64px rgba(10, 15, 30, 0.35);
        }
        .ac-ease { transition: transform 0.65s cubic-bezier(0.66, 0, 0.34, 1); }
        /* Form panel: left half in signup, slides to right half in signin. */
        .ac-formpanel {
          position: absolute; top: 0; left: 0; width: 50%; height: 100%;
          overflow-y: auto; z-index: 1;
        }
        .is-signin .ac-formpanel { transform: translateX(100%); }
        /* Marketing panel: right half in signup, slides to left half in signin. */
        .ac-brand {
          position: absolute; top: 0; left: 50%; width: 50%; height: 100%;
          z-index: 2; pointer-events: none;
        }
        .is-signin .ac-brand { transform: translateX(-100%); }
        /* Diagonal seam — same visual lean (top further right than bottom)
           in BOTH orientations, so the shapes are NOT simple mirrors:
           dark on the right → its LEFT edge is cut, inset at the top;
           dark on the left  → its RIGHT edge is cut, inset at the bottom. */
        .ac-brand-seam, .ac-brand-bg {
          position: absolute; inset: 0;
          transition: clip-path 0.65s cubic-bezier(0.66, 0, 0.34, 1), transform 0.65s cubic-bezier(0.66, 0, 0.34, 1);
        }
        .ac-brand-seam { background: linear-gradient(180deg, #1E9BFF 0%, #7C5CFF 100%); }
        .ac-brand-bg   { background: radial-gradient(620px 420px at 80% 18%, #131B36 0%, #0A0E1E 58%, #070A16 100%); overflow: hidden; }
        .is-signup .ac-brand-seam { clip-path: polygon(11% 0, 100% 0, 100% 100%, 0 100%); transform: translateX(-4px); }
        .is-signup .ac-brand-bg   { clip-path: polygon(11% 0, 100% 0, 100% 100%, 0 100%); }
        .is-signin .ac-brand-seam { clip-path: polygon(0 0, 100% 0, 89% 100%, 0 100%); transform: translateX(4px); }
        .is-signin .ac-brand-bg   { clip-path: polygon(0 0, 100% 0, 89% 100%, 0 100%); }
        .ac-brand-content {
          position: absolute; inset: 0;
          display: flex; flex-direction: column; justify-content: center;
          transition: padding 0.65s cubic-bezier(0.66, 0, 0.34, 1);
        }
        .is-signup .ac-brand-content { padding: 22px 22px 22px 52px; }
        .is-signin .ac-brand-content { padding: 22px 52px 22px 22px; }
        .ac-fade { animation: acFade 0.4s ease both; }
        @keyframes acFade { from { opacity: 0; } to { opacity: 1; } }
        @media (max-width: 780px) {
          .ac-root { height: auto; }
          .ac-brand { display: none; }
          .ac-formpanel { position: relative; width: 100%; height: auto; transform: none !important; }
        }
      `}</style>

      {/* ── Form panel (slides between sides; content follows mode) ── */}
      <div className="ac-formpanel ac-ease">
        <form
          key={mode}
          onSubmit={handleSubmit}
          className="ac-fade"
          style={{
            minHeight: '100%', boxSizing: 'border-box',
            display: 'flex', flexDirection: 'column', justifyContent: 'center',
            padding: signup ? '20px 30px' : '26px 32px',
          }}
        >
          {avatar}

          <h1 style={{ margin: 0, textAlign: 'center', fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
            {signup ? 'Create account' : 'Welcome back'}
          </h1>
          <p style={{ margin: '3px 0 5px', textAlign: 'center', fontSize: 11.5, color: '#64748B' }}>
            {signup ? 'Join Volnexis and start trading smarter' : 'Sign in to continue to your account'}
          </p>

          {signup && (
            <div style={inputWrap}>
              <User size={14} color="#94A3B8" style={prefixIcon} />
              <input
                type="text" placeholder="Full name" value={form.name}
                onChange={setField('name')}
                onFocus={() => setFocused('name')} onBlur={() => setFocused(null)}
                style={inputStyle('name', false)}
              />
              {fieldErr(fieldErrors.name)}
            </div>
          )}

          <div style={inputWrap}>
            <Mail size={14} color="#94A3B8" style={prefixIcon} />
            <input
              type="email" placeholder="Email address" value={form.email}
              onChange={setField('email')}
              onFocus={() => setFocused('email')} onBlur={() => setFocused(null)}
              style={inputStyle('email', false)}
            />
            {fieldErr(fieldErrors.email)}
          </div>

          <div style={inputWrap}>
            <Lock size={14} color="#94A3B8" style={prefixIcon} />
            <input
              type={showPw ? 'text' : 'password'} placeholder="Password" value={form.password}
              onChange={setField('password')}
              onFocus={() => setFocused('password')} onBlur={() => setFocused(null)}
              style={inputStyle('password', true)}
            />
            <button type="button" onClick={() => setShowPw(p => !p)} style={eyeBtn} aria-label="Toggle password visibility">
              {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            {fieldErr(fieldErrors.password)}
          </div>

          {signup ? (
            <>
              <div style={inputWrap}>
                <Lock size={14} color="#94A3B8" style={prefixIcon} />
                <input
                  type={showConfirm ? 'text' : 'password'} placeholder="Confirm password" value={form.confirm}
                  onChange={setField('confirm')}
                  onFocus={() => setFocused('confirm')} onBlur={() => setFocused(null)}
                  style={inputStyle('confirm', true)}
                />
                <button type="button" onClick={() => setShowConfirm(p => !p)} style={eyeBtn} aria-label="Toggle confirm password visibility">
                  {showConfirm ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                {fieldErr(fieldErrors.confirm)}
              </div>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 11.5, color: '#475569', marginTop: 8, cursor: 'pointer', userSelect: 'none' }}>
                <input
                  type="checkbox" checked={agreeTerms}
                  onChange={(e) => { setAgreeTerms(e.target.checked); setError(''); }}
                  style={{ width: 13, height: 13, accentColor: '#1E9BFF', cursor: 'pointer', marginTop: 1, flexShrink: 0 }}
                />
                <span>
                  I agree to the {inertLink('Terms of Service', 'Terms content coming soon')} and {inertLink('Privacy Policy', 'Privacy policy coming soon')}
                </span>
              </label>

              {/* Real Cloudflare Turnstile — completing it enables the button. */}
              {TURNSTILE_SITE_KEY && (
                <div ref={turnstileRef} style={{ display: 'flex', justifyContent: 'center', marginTop: 6, minHeight: 65 }} />
              )}
            </>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 9 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475569', cursor: 'pointer', userSelect: 'none' }}>
                <input
                  type="checkbox" checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  style={{ width: 13, height: 13, accentColor: '#1E9BFF', cursor: 'pointer' }}
                />
                Remember me
              </label>
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={resetSending}
                style={{ background: 'none', border: 'none', padding: 0, fontSize: 12, color: LINK_BLUE, fontWeight: 600, cursor: resetSending ? 'wait' : 'pointer' }}
              >
                {resetSending ? 'Sending…' : 'Forgot password?'}
              </button>
            </div>
          )}

          {messages}

          {submitBtn(signup ? 'Create Account' : 'Sign In')}

          {googleRow}

          {signup
            ? toggleLink('Already have an account?', 'Sign in', 'signin')
            : toggleLink("Don't have an account?", 'Sign up', 'signup')}
        </form>
      </div>

      {/* ── Marketing panel (identical content on either side) ── */}
      <div className="ac-brand ac-ease" aria-hidden="true">
        <div className="ac-brand-seam" />
        <div className="ac-brand-bg">
          <ChartArt />
          <div className="ac-brand-content">
            <span style={{
              alignSelf: 'flex-start', padding: '5px 11px', borderRadius: 999,
              background: 'linear-gradient(90deg, #5B2EE5 0%, #7C5CFF 100%)',
              color: '#fff', fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em',
            }}>
              NEW TO VOLNEXIS?
            </span>

            <h2 style={{ margin: '11px 0 0', fontSize: 25, lineHeight: 1.15, fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
              Welcome to<br />
              <span style={{
                background: 'linear-gradient(90deg, #4DA6FF 0%, #8B5CFF 100%)',
                WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
              }}>
                Volnexis
              </span>
            </h2>

            <p style={{ margin: '9px 0 0', fontSize: 11.5, lineHeight: 1.5, color: '#AEB6C8', maxWidth: 250 }}>
              Your all-in-one AI-powered trading terminal for smarter decisions and better returns.
            </p>

            <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 13 }}>
              {FEATURES.map(({ Icon, color, title, desc }) => (
                <div key={title} style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: '50%', flexShrink: 0,
                    background: 'rgba(30, 60, 130, 0.28)',
                    border: '1px solid rgba(90, 140, 255, 0.28)',
                    display: 'grid', placeContent: 'center',
                    boxShadow: '0 0 14px rgba(50, 110, 255, 0.18)',
                  }}>
                    <Icon size={15} color={color} strokeWidth={2} />
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#FFFFFF' }}>{title}</p>
                    <p style={{ margin: '2px 0 0', fontSize: 10.5, lineHeight: 1.45, color: '#8B95A5', maxWidth: 215 }}>{desc}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Static decorative dots (no carousel exists to hook into) */}
            <div style={{ position: 'absolute', bottom: 16, left: 24, display: 'flex', gap: 5 }}>
              <span style={{ width: 14, height: 4, borderRadius: 999, background: '#7C5CFF' }} />
              <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'rgba(255,255,255,0.28)' }} />
              <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'rgba(255,255,255,0.28)' }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
