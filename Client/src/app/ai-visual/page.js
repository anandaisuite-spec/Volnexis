'use client';

/**
 * /ai-visual — Vexa AI chat page. Visuals follow the provided reference:
 * dark navy chrome, candlestick line-art backdrop, glass panels,
 * cyan/blue/purple gradients, floating bottom input bar.
 *
 * ALL chat logic is unchanged from the previous layout: shared
 * WebSocket pipeline (same as FloatingChat), chatlog persistence +
 * auto-titling, session switcher (now in the "Current Chat" dropdown),
 * screen share + vision frames, SignalCard rendering, PipChatbot
 * popout. The global Navbar hides itself on this route (Navbar.jsx).
 */

import { useState, useRef, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useTheme } from '@/context/ThemeContext';
import { useScreenShare } from '@/context/ScreenShareContext';
import { useWebSocket } from '@/context/WebSocketContext';
import { useAuth } from '@/context/AuthContext';
import { getIdToken } from '@/services/authService';
import { useSignalMode } from '@/hooks/useSignalMode';
import {
  Send, Monitor, ChevronDown, Plus, X, Loader2, Sparkles, TrendingUp,
  GraduationCap, Moon, Sun, Shield, PieChart, ExternalLink, Trash2, ArrowLeft,
} from 'lucide-react';
import PipChatbot from '@/components/PipChatbot';
import FloatingChat from '@/components/FloatingChat';
import SignalCard from '@/components/SignalCard';
import AdvancedSignalCard from '@/components/AdvancedSignalCard';
import {
  getSessionsByUid,
  getSessionByAiid,
  createSession,
  appendMessage,
} from '@/services/chatLogService';

const CYAN   = '#22d3ee';
const GRAD   = 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)';

/* ── Live screen preview ── */
function ScreenVideo({ stream }) {
  const videoRef = useRef(null);
  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream]);
  return (
    <video
      ref={videoRef}
      autoPlay
      muted
      playsInline
      style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#000' }}
    />
  );
}

/* ── Decorative candlestick line-art backdrop (pure SVG, no data) ── */
function ChartBackdrop() {
  const sticks = [
    { x: 30,  y: 300, h: 70 }, { x: 70,  y: 250, h: 90 }, { x: 110, y: 290, h: 60 },
    { x: 150, y: 220, h: 80 }, { x: 190, y: 260, h: 70 }, { x: 230, y: 190, h: 85 },
  ];
  return (
    <svg viewBox="0 0 280 560" aria-hidden="true" style={{ position: 'absolute', top: 90, bottom: 0, width: 280, opacity: 0.16, pointerEvents: 'none' }}>
      {sticks.map((c, i) => (
        <g key={i}>
          <line x1={c.x + 8} y1={c.y - 30} x2={c.x + 8} y2={c.y + c.h + 30} stroke="#1e4a8a" strokeWidth="2" />
          <rect x={c.x} y={c.y} width="16" height={c.h} rx="2" fill="#173a6e" />
        </g>
      ))}
      <path d="M 0 480 C 60 430, 120 460, 170 380 S 250 260, 290 220" stroke="#0ea5e9" strokeWidth="2" fill="none" opacity="0.7" />
    </svg>
  );
}

function timeFmt(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function sessionTimeLabel(updatedAt) {
  if (!updatedAt) return '';
  const d   = new Date(updatedAt);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// Real local time drives the greeting — never hardcoded.
function greetingWord() {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning';
  if (h < 17) return 'Good Afternoon';
  return 'Good Evening';
}

// The three suggestion chips (exact prompts submitted through the pipeline).
const CHIPS = [
  { label: "What's the Risk?",        Icon: Shield,     color: CYAN,      glow: 'rgba(34,211,238,0.14)' },
  { label: "Find Today's Best Trades", Icon: TrendingUp, color: '#a78bfa', glow: 'rgba(167,139,250,0.14)' },
  { label: 'Market Overview',          Icon: PieChart,   color: '#34d399', glow: 'rgba(52,211,153,0.14)' },
];

export default function AIVisualPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const { user } = useAuth();
  const { isSharing, stream, error: shareError, startScreenShare, stopScreenShare, dismissError, captureFrame } = useScreenShare();
  const { aiConnected, marketOpen, messages: wsMessages, isThinking, sendMessage: wsSend, setMessages: setWsMessages, aiSignals } = useWebSocket();

  const [sessions,     setSessions]     = useState([]);
  const [activeAiid,   setActiveAiid]   = useState(null);
  const [loadAiidTrigger, setLoadAiidTrigger] = useState(null); // bump to force conversation reload
  const [inputText,    setInputText]    = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isPipOpen,    setIsPipOpen]    = useState(false);
  const [signalMode,   setSignalMode]   = useState('beginner');
  // Mandatory per-visit gate: no chat interaction until the user picks
  // beginner/advanced. Resets on every mount (every page visit).
  const [modeChosen,   setModeChosen]   = useState(false);
  // Ref mirror so the async profile-seed fetch can't stomp an explicit
  // modal choice that lands while the fetch is still in flight.
  const modeChosenRef = useRef(false);

  // Shared mirror + profile persistence for the beginner/advanced choice so
  // the FloatingChat popout inherits it. This page keeps owning `signalMode`
  // for modal gating and the pill; the hook only handles the localStorage
  // mirror + PATCH. Its own profile-seed is disabled here — the page's seed
  // effect below (with the modeChosenRef race guard) is the authoritative one.
  const { setMode: mirrorSignalMode } = useSignalMode({ seedFromProfile: false });

  const messagesEndRef     = useRef(null);
  const dropdownRef        = useRef(null);
  const lastSavedAiTextRef = useRef(null); // de-dupe assistant saves
  const wasThinkingRef     = useRef(false); // detect isThinking true→false edge

  // ── Page palette (mock is dark-first; light theme gets a soft variant) ─
  const pageBg    = isDark ? '#04070f' : '#eef2f9';
  const panelBg   = isDark ? 'rgba(10, 16, 30, 0.72)' : 'rgba(255,255,255,0.85)';
  const panelBrd  = isDark ? 'rgba(56, 88, 150, 0.35)' : '#dbe3f0';
  const textMain  = isDark ? '#f1f5f9' : '#0f172a';
  const textMuted = isDark ? '#7c8aa5' : '#64748b';

  // ── Resolve uid from localStorage ─────────────────────────────────
  const uid = useMemo(() => {
    if (typeof window === 'undefined') return null;
    try { return JSON.parse(localStorage.getItem('volnexis_user') || '{}')?.uid ?? null; }
    catch { return null; }
  }, []);

  // ── Seed the experience pill from the user's REAL profile level ────
  // (User.experienceLevel, editable on /profile). The pill doubles as the
  // existing beginner/advanced signal-mode toggle — never hardcoded.
  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const res  = await fetch('/api/user/profile', { headers: { Authorization: `Bearer ${token}` } });
        const json = await res.json().catch(() => null);
        const lvl  = json?.data?.profile?.experienceLevel;
        // Pre-seed only — never override an explicit modal choice that
        // landed while this fetch was in flight.
        if (lvl && !modeChosenRef.current) {
          setSignalMode(lvl.toLowerCase() === 'beginner' ? 'beginner' : 'advanced');
        }
      } catch { /* keep default */ }
    })();
  }, [user]);

  // ── Init activeAiid from sessionStorage on mount, then trigger load ─
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sid = sessionStorage.getItem('volnexis_sessionId') || sessionStorage.getItem('volnexis_tabId');
    if (sid) {
      setActiveAiid(sid);
      setLoadAiidTrigger(sid); // explicit load only on mount
    }
  }, []);

  // ── Load sessions ──────────────────────────────────────────────────
  const refreshSessions = async () => {
    if (!uid) return;
    const data = await getSessionsByUid(uid);
    if (data?.success && Array.isArray(data.data)) setSessions(data.data);
  };

  useEffect(() => {
    refreshSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  // ── Load conversation ONLY on explicit trigger (mount or dropdown click) ──
  // Critical: must NOT depend on activeAiid alone, otherwise the send-flow's
  // setActiveAiid() refetches and wipes a mid-stream AI reply.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!loadAiidTrigger) { setWsMessages([]); return; }
      const aiidToLoad = loadAiidTrigger.includes(':') ? loadAiidTrigger.split(':')[0] : loadAiidTrigger;
      const data = await getSessionByAiid(aiidToLoad);
      if (cancelled) return;
      if (data?.success && Array.isArray(data.data?.conversation)) {
        const restored = data.data.conversation.map((m, i) => {
          // Signal cards are persisted as JSON strings (the chatlog schema
          // stores content as String) — detect and revive them so history
          // re-renders the real card, not an empty text bubble.
          let content = m.content;
          let type;
          if (typeof content === 'string' && content.startsWith('{')) {
            try {
              const parsed = JSON.parse(content);
              if (parsed && typeof parsed === 'object' &&
                  (parsed.action || parsed.decision || parsed.signal || parsed.advanced)) {
                content = parsed;
                type    = 'analysis';
              }
            } catch { /* not a card — keep as plain text */ }
          }
          return {
            id:        `restored-${i}-${m.timestamp ?? Date.now()}`,
            role:      m.role === 'user' ? 'user' : 'assistant',
            content,
            ...(type ? { type } : {}),
            timestamp: m.timestamp,
          };
        });
        setWsMessages(restored);
      } else {
        setWsMessages([]);
      }
    }
    load();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAiidTrigger]);

  // ── Persist AI reply + auto-title on streaming-complete edge ────────
  useEffect(() => {
    const justFinished = wasThinkingRef.current && !isThinking;
    wasThinkingRef.current = isThinking;
    if (!justFinished) return;
    if (!activeAiid) return;

    // Text replies AND signal cards both count — cards have object content
    // and are serialized to JSON for the chatlog's String content field
    // (the restore path revives them back into cards).
    const lastAi = [...wsMessages].reverse().find(
      m => m.role === 'assistant' && (
        (typeof m.content === 'string' && m.content.length > 0) ||
        (m.content !== null && typeof m.content === 'object')
      ),
    );
    if (!lastAi) return;
    if (String(lastAi.id).startsWith('restored-')) return;

    const toSave = typeof lastAi.content === 'string'
      ? lastAi.content
      : JSON.stringify(lastAi.content);
    if (lastSavedAiTextRef.current === toSave) return;

    lastSavedAiTextRef.current = toSave;

    const userCount = wsMessages.filter(
      (m) => m.role === 'user' && !String(m.id).startsWith('restored-'),
    ).length;

    appendMessage(activeAiid, 'assistant', toSave, { access: signalMode === 'advanced' ? 'advance' : 'beginner' })
      .then(async () => {
        if (!uid) { refreshSessions(); return; }

        if (userCount <= 6) {
          const result = await fetch(`/api/chatlog/${activeAiid}/generate-title`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ force: true }),
          }).then((r) => r.json()).catch(() => null);

          const newTitle = result?.title;
          if (newTitle && !result?.skipped) {
            setSessions((prev) => prev.map((s) =>
              s.aiid === activeAiid ? { ...s, title: newTitle } : s,
            ));
          }
        }

        refreshSessions();
      });
  }, [isThinking, wsMessages, activeAiid]);

  // ── Scroll to bottom ──────────────────────────────────────────────
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [wsMessages, isThinking]);

  // ── Close dropdown on outside click ───────────────────────────────
  useEffect(() => {
    function handler(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setDropdownOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // ── Active session lookup for the dropdown label ───────────────────
  const activeSession = sessions.find(s => s.aiid === activeAiid) ?? null;
  const activeTitle   = activeSession?.title || (activeAiid ? 'Current Chat' : 'New Chat');

  // ── Ensure a session exists in MongoDB; returns the aiid ──────────
  async function ensureSession(firstText) {
    let aiid = activeAiid || sessionStorage.getItem('volnexis_sessionId') || sessionStorage.getItem('volnexis_tabId');
    if (!aiid) {
      aiid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `aiid_${Date.now()}`;
    }
    sessionStorage.setItem('volnexis_sessionId', aiid);
    setActiveAiid(aiid);

    if (!uid) return aiid; // guest — skip persistence

    const existing = await getSessionByAiid(aiid);
    if (!existing?.success) {
      await createSession({
        sessionId: aiid,
        uid,
        aiid,
        title:  firstText ? firstText.slice(0, 40) : 'New Chat',
        access: signalMode === 'advanced' ? 'advance' : 'beginner',
      });
      refreshSessions();
    }
    return aiid;
  }

  // ── Send a message through the SAME pipeline as FloatingChat ───────
  async function sendMessage(msgOrText) {
    const isObj   = msgOrText && typeof msgOrText === 'object';
    const msgType = isObj ? (msgOrText.type ?? 'query') : 'query';
    const trimmed = isObj
      ? (msgOrText.text ?? msgOrText.symbol ?? '').trim()
      : (msgOrText ?? inputText).trim();

    if (!trimmed) return;
    if (!isObj) setInputText('');

    const displayText = msgType === 'analyze_trade' ? `Analyse ${trimmed}` : trimmed;
    const aiid = await ensureSession(displayText);

    setWsMessages(prev => [...prev, {
      id:        `user-${Date.now()}`,
      role:      'user',
      content:   displayText,
      timestamp: new Date(),
    }]);

    await appendMessage(aiid, 'user', displayText, { access: signalMode === 'advanced' ? 'advance' : 'beginner' });

    const frame = (isSharing && captureFrame) ? (await captureFrame()) : null;

    if (msgType === 'analyze_trade') {
      wsSend({ type: 'analyze_trade', symbol: trimmed, mode: signalMode });
    } else {
      wsSend({ type: 'query', text: trimmed, mode: signalMode, frame });
    }
  }

  function handleKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  }

  // Entry-modal choice: sets the mode for this visit, unlocks the chat, and
  // hands persistence to the shared hook — which mirrors the choice to
  // localStorage (so the FloatingChat popout inherits it) and PATCHes the
  // profile when signed in. Guests get the in-session mode only.
  const chooseMode = (m) => {
    setSignalMode(m);
    setModeChosen(true);
    modeChosenRef.current = true;
    mirrorSignalMode(m); // localStorage mirror + best-effort profile PATCH
  };

  const handleNewChat = () => {
    const newAiid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `aiid_${Date.now()}`;
    sessionStorage.setItem('volnexis_sessionId', newAiid);
    setActiveAiid(newAiid);
    setLoadAiidTrigger(null);
    setWsMessages([]);
    lastSavedAiTextRef.current = null;
    setDropdownOpen(false);
    // Reset the AI's server-side conversation memory too — a new chat
    // must not inherit context from the previous session.
    try { wsSend({ type: 'clear_context' }); } catch { /* ws not ready */ }
  };

  const handleLoadSession = (aiid) => {
    sessionStorage.setItem('volnexis_sessionId', aiid);
    setActiveAiid(aiid);
    setLoadAiidTrigger(aiid + ':' + Date.now());
    setDropdownOpen(false);
    lastSavedAiTextRef.current = null;
  };

  const firstName = (user?.name ?? 'Trader').split(' ')[0];
  const emptyState = wsMessages.length === 0 && !isThinking;

  const pillBase = {
    display: 'flex', alignItems: 'center', gap: 7,
    padding: '8px 16px', borderRadius: 999,
    fontSize: 13, fontWeight: 600, cursor: 'pointer',
    background: 'transparent', whiteSpace: 'nowrap',
  };

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: pageBg, boxSizing: 'border-box', position: 'relative' }}>
      <style>{`
        .vx-msg-area::-webkit-scrollbar { width: 4px; }
        .vx-msg-area::-webkit-scrollbar-track { background: transparent; }
        .vx-msg-area::-webkit-scrollbar-thumb { background: ${isDark ? '#1e293b' : '#e2e8f0'}; border-radius: 4px; }
        .vx-chip { transition: transform 0.15s, border-color 0.15s; }
        .vx-chip:hover { transform: translateY(-2px); border-color: rgba(56,189,248,0.5) !important; }
        .vx-iconbtn { transition: background 0.15s, border-color 0.15s; }
        .vx-iconbtn:hover { border-color: rgba(56,189,248,0.5) !important; }
        @keyframes vx-blink { 0%,100% { opacity: 1; } 50% { opacity: 0; } }
        @keyframes vx-spin { from{transform:rotate(0)} to{transform:rotate(360deg)} }
        @keyframes vx-pulse { 0%,100%{opacity:1} 50%{opacity:0.45} }
      `}</style>

      {/* ── LEFT PANEL: Screen preview (unchanged behavior) ── */}
      {isSharing && (
        <div style={{
          flex: '0 0 58%', display: 'flex', flexDirection: 'column',
          background: '#000', borderRight: `1px solid ${panelBrd}`, overflow: 'hidden',
        }}>
          <div style={{
            padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0,
            borderBottom: '1px solid rgba(34,211,238,0.2)', background: 'rgba(34,211,238,0.06)',
          }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: CYAN, animation: 'vx-pulse 1.5s ease-in-out infinite', flexShrink: 0 }} />
            <span style={{ fontSize: 13, color: CYAN, fontWeight: 500 }}>Live Screen Preview</span>
            <button
              onClick={stopScreenShare}
              style={{
                marginLeft: 'auto', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)',
                borderRadius: 6, padding: '4px 12px', fontSize: 12, color: '#ef4444', cursor: 'pointer', fontWeight: 500,
              }}
            >
              Stop Sharing
            </button>
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {stream && <ScreenVideo stream={stream} />}
          </div>
        </div>
      )}

      {/* ── MAIN COLUMN ── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>

        {/* Decorative backdrop (empty state only, dark theme) */}
        {emptyState && !isSharing && isDark && (
          <>
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0 }}><ChartBackdrop /></div>
            <div style={{ position: 'absolute', right: 0, top: 0, bottom: 0, transform: 'scaleX(-1)' }}><ChartBackdrop /></div>
            <div style={{
              position: 'absolute', inset: 0, pointerEvents: 'none',
              background: 'radial-gradient(900px 400px at 50% 0%, rgba(37,99,235,0.10), transparent 65%)',
            }} />
          </>
        )}

        {/* ══ TOP BAR ══
            zIndex must beat vx-msg-area's (5): both are flex items, so
            z-index applies, and the session dropdown's own zIndex lives
            INSIDE this stacking context — with equal z the transparent
            message area painted above it and swallowed clicks on every
            dropdown row that overlapped it. */}
        <div style={{ padding: '14px 18px 0', flexShrink: 0, zIndex: 50 }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 12,
            background: panelBg, backdropFilter: 'blur(12px)',
            border: `1px solid ${panelBrd}`, borderRadius: 20,
            padding: '10px 16px',
          }}>
            {/* Vexa AI wordmark — page-scoped rebrand for /ai-visual only */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <img
                src={isDark ? '/logo.png.png' : '/logo-light.png'}
                alt="Vexa AI"
                style={{ height: 32, width: 'auto', ...(isDark ? { mixBlendMode: 'screen' } : {}) }}
              />
              <span style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>
                <span style={{ color: textMain }}>Vexa </span>
                <span style={{ color: CYAN }}>AI</span>
              </span>
            </div>

            {/* Current Chat dropdown — the existing session switcher */}
            <div ref={dropdownRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setDropdownOpen(o => !o)}
                className="vx-iconbtn"
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '9px 16px', borderRadius: 12,
                  border: `1px solid ${panelBrd}`, background: isDark ? 'rgba(8,13,26,0.8)' : '#fff',
                  cursor: 'pointer', fontSize: 13.5, fontWeight: 600, color: textMain,
                  maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
              >
                {activeTitle}
                <ChevronDown size={14} color={textMuted} style={{ transform: dropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
              </button>
              {dropdownOpen && (
                <div style={{
                  position: 'absolute', top: '115%', left: 0, zIndex: 300,
                  background: isDark ? '#0a101e' : '#ffffff',
                  border: `1px solid ${panelBrd}`, borderRadius: 14,
                  boxShadow: '0 12px 40px rgba(0,0,0,0.4)', width: 260, padding: '8px 0',
                  maxHeight: 340, overflowY: 'auto',
                }}>
                  <button
                    onClick={handleNewChat}
                    style={{
                      width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                      padding: '9px 14px', background: 'none', border: 'none',
                      color: CYAN, fontSize: 13, fontWeight: 700, cursor: 'pointer', textAlign: 'left',
                    }}
                  >
                    <Plus size={14} /> New Chat
                  </button>
                  <div style={{ fontSize: 10, fontWeight: 700, color: textMuted, padding: '6px 14px 6px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Recent Chats</div>
                  {sessions.length === 0 && (
                    <div style={{ padding: '6px 14px 10px', fontSize: 12, color: textMuted }}>No chats yet.</div>
                  )}
                  {sessions.slice(0, 8).map(s => (
                    <div
                      key={s.aiid}
                      onClick={() => handleLoadSession(s.aiid)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 9,
                        padding: '8px 14px', cursor: 'pointer', fontSize: 13, color: textMain,
                        background: s.aiid === activeAiid ? (isDark ? 'rgba(34,211,238,0.08)' : 'rgba(0,0,0,0.04)') : 'transparent',
                      }}
                    >
                      {s.aiid === activeAiid
                        ? <span style={{ color: CYAN, fontSize: 14 }}>✓</span>
                        : <span style={{ width: 14 }} />}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                        {s.title || 'Untitled Chat'}
                      </span>
                      <span style={{ fontSize: 10, color: textMuted, flexShrink: 0 }}>{sessionTimeLabel(s.updatedAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right cluster */}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
              {/* Connection dot (honest status, small) */}
              <span title={aiConnected ? 'AI connected' : 'Connecting…'} style={{ width: 7, height: 7, borderRadius: '50%', background: aiConnected ? '#22c55e' : '#f59e0b', flexShrink: 0 }} />

              {/* Experience pill — click to toggle Beginner ↔ Advanced anytime.
                  The mandatory entry modal still sets the initial choice; both
                  write through chooseMode → the shared useSignalMode source, so
                  FloatingChat and the profile stay in sync either way. */}
              <button
                type="button"
                onClick={() => chooseMode(signalMode === 'advanced' ? 'beginner' : 'advanced')}
                title={`Experience level — click to switch to ${signalMode === 'advanced' ? 'Beginner' : 'Advanced'}`}
                style={{
                  ...pillBase,
                  border: '1px solid rgba(34,211,238,0.45)', color: CYAN,
                  background: 'rgba(34,211,238,0.06)', fontFamily: 'inherit',
                }}
              >
                <GraduationCap size={15} />
                <span style={{ textTransform: 'capitalize' }}>{signalMode}</span>
              </button>

              {/* Market status — real, from marketHours via the WS feed */}
              <span style={{
                ...pillBase, cursor: 'default',
                border: `1px solid ${marketOpen ? 'rgba(34,197,94,0.45)' : 'rgba(239,68,68,0.45)'}`,
                color: marketOpen ? '#22c55e' : '#ef4444',
                background: marketOpen ? 'rgba(34,197,94,0.06)' : 'rgba(239,68,68,0.06)',
              }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: marketOpen ? '#22c55e' : '#ef4444', animation: 'vx-pulse 1.8s ease-in-out infinite' }} />
                {marketOpen ? 'Market Open' : 'Market Closed'}
              </span>

              {/* Theme toggle — reuses the app-wide ThemeContext */}
              <button
                onClick={toggleTheme}
                className="vx-iconbtn"
                aria-label="Toggle theme"
                style={{
                  width: 40, height: 40, borderRadius: '50%', display: 'grid', placeContent: 'center',
                  border: `1px solid ${panelBrd}`, background: 'transparent', cursor: 'pointer', color: textMuted,
                }}
              >
                {isDark ? <Moon size={17} /> : <Sun size={17} />}
              </button>

              {/* Avatar — links to the profile page, same as the global navbar */}
              <Link
                href="/profile"
                style={{
                  width: 40, height: 40, borderRadius: '50%', display: 'grid', placeContent: 'center',
                  background: GRAD, color: '#fff', fontSize: 16, fontWeight: 700, flexShrink: 0,
                  textDecoration: 'none', cursor: 'pointer',
                }}
                title={user ? `${user.name} — view profile` : 'Sign in to view profile'}
              >
                {(user?.name ?? 'T').charAt(0).toUpperCase()}
              </Link>

              {/* Clear chat (kept from old layout) */}
              <button
                onClick={() => setWsMessages([])}
                className="vx-iconbtn"
                title="Clear chat"
                style={{ width: 36, height: 36, borderRadius: 10, display: 'grid', placeContent: 'center', border: `1px solid ${panelBrd}`, background: 'transparent', cursor: 'pointer' }}
              >
                <Trash2 size={14} color={textMuted} />
              </button>
            </div>
          </div>

          {/* Back to the rest of the app (global navbar is hidden here) */}
          <Link
            href="/dashboard"
            className="vx-iconbtn"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 7,
              marginTop: 8, padding: '7px 14px', borderRadius: 999,
              border: `1px solid ${panelBrd}`, background: panelBg, backdropFilter: 'blur(10px)',
              color: textMuted, fontSize: 12.5, fontWeight: 600, textDecoration: 'none',
            }}
          >
            <ArrowLeft size={14} /> Back
          </Link>
        </div>

        {/* ══ BODY ══ */}
        {isPipOpen ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: textMuted, zIndex: 5 }}>
            <span style={{ fontSize: 28 }}>💬</span>
            <p style={{ fontSize: 14, margin: 0 }}>Chat is in the floating window</p>
            <button
              onClick={() => setIsPipOpen(false)}
              style={{
                background: panelBg, border: `1px solid ${panelBrd}`,
                borderRadius: 10, padding: '8px 18px', color: textMain, cursor: 'pointer', fontSize: 13,
              }}
            >Bring Back</button>
          </div>
        ) : (
        <div className="vx-msg-area" style={{ flex: 1, overflowY: 'auto', padding: '20px 28px', display: 'flex', flexDirection: 'column', zIndex: 5 }}>

          {shareError && (
            <div style={{
              alignSelf: 'center', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 16px', borderRadius: 10, background: 'rgba(239,68,68,0.08)',
              border: '1px solid rgba(239,68,68,0.4)', color: '#ef4444', fontSize: 13, fontWeight: 600,
            }}>
              <span>⚠ {shareError}</span>
              <button onClick={dismissError} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#ef4444', display: 'flex', padding: 0 }}>
                <X size={14} />
              </button>
            </div>
          )}

          {/* ── Greeting state (no messages yet) ── */}
          {emptyState && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, gap: 0 }}>
              <span style={{
                width: 74, height: 74, borderRadius: '50%', display: 'grid', placeContent: 'center',
                border: '1px solid rgba(34,211,238,0.5)', background: 'rgba(34,211,238,0.06)',
                boxShadow: '0 0 34px rgba(34,211,238,0.25)', marginBottom: 26,
              }}>
                <Sparkles size={30} color={CYAN} />
              </span>

              <h1 style={{ margin: 0, fontSize: 'clamp(34px, 5vw, 56px)', fontWeight: 800, letterSpacing: '-0.02em', textAlign: 'center', lineHeight: 1.1 }}>
                <span style={{ color: textMain }}>{greetingWord()} </span>
                <span style={{ color: CYAN }}>{firstName}</span>
              </h1>
              <p style={{ margin: '16px 0 0', fontSize: 'clamp(16px, 2vw, 22px)', color: textMuted, textAlign: 'center' }}>
                Which stock you want to see today
              </p>

              {/* Suggestion chips — submit their exact prompt through the real pipeline */}
              <div style={{ display: 'flex', gap: 18, marginTop: 44, flexWrap: 'wrap', justifyContent: 'center' }}>
                {CHIPS.map(({ label, Icon, color, glow }) => (
                  <button
                    key={label}
                    className="vx-chip"
                    onClick={() => sendMessage(label)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 16,
                      minWidth: 240, padding: '22px 24px 26px',
                      background: panelBg, backdropFilter: 'blur(10px)',
                      border: `1px solid ${panelBrd}`, borderRadius: 18,
                      cursor: 'pointer', position: 'relative', overflow: 'hidden',
                    }}
                  >
                    <span style={{
                      width: 52, height: 52, borderRadius: 14, display: 'grid', placeContent: 'center',
                      background: glow, border: `1px solid ${color}44`, flexShrink: 0,
                    }}>
                      <Icon size={23} color={color} />
                    </span>
                    <span style={{ fontSize: 16.5, fontWeight: 700, color: textMain, textAlign: 'left', lineHeight: 1.3 }}>{label}</span>
                    {/* colored underline accent */}
                    <span style={{ position: 'absolute', bottom: 0, left: '18%', right: '35%', height: 3, borderRadius: 99, background: color, opacity: 0.9 }} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ── Messages ── */}
          {wsMessages.map(msg => {
            const isUser     = msg.role === 'user';
            const isAnalysis = msg.type === 'analysis';
            const isError    = msg.role === 'error';
            return (
              <div key={msg.id} style={{ display: 'flex', justifyContent: isUser ? 'flex-end' : 'flex-start', marginBottom: 20, gap: 12, width: '100%', maxWidth: 900, margin: '0 auto 20px' }}>
                {!isUser && !isAnalysis && (
                  <span style={{
                    width: 34, height: 34, borderRadius: 10, flexShrink: 0, display: 'grid', placeContent: 'center', marginTop: 2,
                    background: 'linear-gradient(135deg, rgba(34,211,238,0.15), rgba(37,99,235,0.15))',
                    border: '1px solid rgba(34,211,238,0.35)',
                  }}>
                    <Sparkles size={16} color={CYAN} />
                  </span>
                )}

                <div style={{ maxWidth: '75%', display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {!isUser && !isAnalysis && (
                    <div style={{ fontSize: 12, fontWeight: 700, color: textMain, marginBottom: 2 }}>Vexa AI</div>
                  )}

                  {isAnalysis ? (
                    signalMode === 'advanced' && msg.content?.advanced
                      ? <AdvancedSignalCard data={msg.content} />
                      : <SignalCard data={msg.content} mode={signalMode} />
                  ) : isUser ? (
                    <div style={{
                      padding: '11px 16px', borderRadius: '16px 16px 4px 16px',
                      background: isDark ? 'rgba(37,99,235,0.18)' : '#e3ebfb',
                      border: '1px solid rgba(59,130,246,0.3)',
                      fontSize: 14, lineHeight: 1.55, color: textMain, whiteSpace: 'pre-wrap',
                    }}>{msg.content}</div>
                  ) : (
                    <div style={{
                      padding: '14px 18px', borderRadius: '4px 16px 16px 16px',
                      background: isError ? 'rgba(239,68,68,0.08)' : panelBg,
                      border: `1px solid ${isError ? 'rgba(239,68,68,0.4)' : panelBrd}`,
                      color: isError ? '#ef4444' : (isDark ? '#c9d5e8' : '#374151'),
                      fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-wrap',
                    }}>
                      {typeof msg.content === 'string' ? msg.content : ''}
                      {msg.streaming && <span style={{ animation: 'vx-blink 1s infinite' }}>▋</span>}
                    </div>
                  )}

                  <span style={{ fontSize: 10, color: textMuted, alignSelf: isUser ? 'flex-end' : 'flex-start' }}>{timeFmt(msg.timestamp)}</span>
                </div>
              </div>
            );
          })}

          {/* Thinking indicator */}
          {isThinking && (
            <div style={{ display: 'flex', gap: 12, marginBottom: 20, width: '100%', maxWidth: 900, margin: '0 auto 20px' }}>
              <span style={{
                width: 34, height: 34, borderRadius: 10, flexShrink: 0, display: 'grid', placeContent: 'center',
                background: 'linear-gradient(135deg, rgba(34,211,238,0.15), rgba(37,99,235,0.15))',
                border: '1px solid rgba(34,211,238,0.35)',
              }}>
                <Sparkles size={16} color={CYAN} />
              </span>
              <div style={{ padding: '12px 16px', borderRadius: '4px 16px 16px 16px', background: panelBg, border: `1px solid ${panelBrd}` }}>
                <span style={{ fontSize: 13, color: textMuted }}>Vexa AI is thinking…</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
        )}

        {/* ══ FLOATING INPUT BAR ══ */}
        <div style={{ padding: '10px 26px 22px', flexShrink: 0, zIndex: 5 }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: panelBg, backdropFilter: 'blur(14px)',
            border: '1px solid rgba(99,102,241,0.4)',
            boxShadow: '0 0 30px rgba(37,99,235,0.14)',
            borderRadius: 26, padding: '10px 12px 10px 12px',
            maxWidth: 1180, margin: '0 auto', width: '100%', boxSizing: 'border-box',
          }}>
            <span style={{
              width: 44, height: 44, borderRadius: '50%', display: 'grid', placeContent: 'center', flexShrink: 0,
              background: 'rgba(34,211,238,0.08)', border: '1px solid rgba(34,211,238,0.35)',
            }}>
              <Sparkles size={18} color={CYAN} />
            </span>

            <textarea
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={handleKey}
              placeholder={isSharing ? "Ask about what's on your screen..." : 'Ask anything about markets, stocks...'}
              rows={1}
              style={{
                flex: 1, border: 'none', outline: 'none', resize: 'none',
                background: 'transparent', fontSize: 15, lineHeight: 1.55,
                color: textMain, fontFamily: 'inherit',
                maxHeight: 120, overflowY: 'auto', alignSelf: 'center',
              }}
              onInput={e => { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px'; }}
            />

            {/* Pop Out — existing PipChatbot/FloatingChat popout logic */}
            <button
              onClick={() => setIsPipOpen(true)}
              className="vx-iconbtn"
              title="Pop out chat to floating window"
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '0 18px', height: 46, borderRadius: 14, flexShrink: 0,
                border: `1px solid ${panelBrd}`, background: isDark ? 'rgba(8,13,26,0.8)' : '#fff',
                color: textMain, cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
              }}
            >
              <ExternalLink size={15} />
              Pop Out
            </button>

            {/* Screen share toggle (the secondary icon button) */}
            <button
              onClick={isSharing ? stopScreenShare : startScreenShare}
              className="vx-iconbtn"
              title={isSharing ? 'Stop screen share' : 'Share your screen for chart vision'}
              style={{
                width: 46, height: 46, borderRadius: 14, display: 'grid', placeContent: 'center', flexShrink: 0,
                border: `1px solid ${isSharing ? 'rgba(34,211,238,0.55)' : panelBrd}`,
                background: isSharing ? 'rgba(34,211,238,0.12)' : (isDark ? 'rgba(8,13,26,0.8)' : '#fff'),
                cursor: 'pointer',
              }}
            >
              <Monitor size={17} color={isSharing ? CYAN : textMuted} />
            </button>

            {/* Gradient send */}
            <button
              onClick={() => sendMessage()}
              disabled={!inputText.trim() || isThinking}
              style={{
                width: 50, height: 50, borderRadius: '50%', border: 'none', flexShrink: 0,
                background: inputText.trim() && !isThinking ? GRAD : (isDark ? '#141b2c' : '#e2e8f0'),
                boxShadow: inputText.trim() && !isThinking ? '0 6px 20px rgba(79,70,229,0.45)' : 'none',
                cursor: inputText.trim() && !isThinking ? 'pointer' : 'default',
                display: 'grid', placeContent: 'center', transition: 'background 0.15s',
              }}
            >
              {isThinking
                ? <Loader2 size={17} color={CYAN} style={{ animation: 'vx-spin 1s linear infinite' }} />
                : <Send size={17} color={inputText.trim() ? '#fff' : textMuted} style={{ marginLeft: -2 }} />
              }
            </button>
          </div>
          <div style={{ textAlign: 'center', fontSize: 10, color: textMuted, marginTop: 8 }}>
            Vexa AI can make mistakes. Please verify important information. Computed activity ranking — not investment advice.
          </div>
        </div>

      </div>

      <PipChatbot isOpen={isPipOpen} onClose={() => setIsPipOpen(false)}>
        <FloatingChat onClose={() => setIsPipOpen(false)} />
      </PipChatbot>

      {/* ══ MANDATORY EXPERIENCE GATE ══
          Shown on every visit; blocks all interaction (full-viewport
          overlay, no click-outside, no Escape) until a choice is made. */}
      {!modeChosen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 2000,
          background: 'rgba(3, 6, 14, 0.72)',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
        }}>
          <div style={{
            background: isDark ? 'rgba(10, 16, 30, 0.95)' : '#ffffff',
            border: `1px solid ${panelBrd}`, borderRadius: 22,
            padding: '34px 34px 30px', width: '100%', maxWidth: 560,
            boxShadow: '0 30px 80px rgba(0,0,0,0.5)', textAlign: 'center',
          }}>
            <span style={{
              width: 56, height: 56, borderRadius: '50%', display: 'inline-grid', placeContent: 'center',
              border: '1px solid rgba(34,211,238,0.5)', background: 'rgba(34,211,238,0.06)',
              boxShadow: '0 0 26px rgba(34,211,238,0.22)', marginBottom: 18,
            }}>
              <GraduationCap size={26} color={CYAN} />
            </span>
            <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: textMain, letterSpacing: '-0.02em' }}>
              Are you a beginner or advanced trader?
            </h2>
            <p style={{ margin: '10px 0 24px', fontSize: 13.5, color: textMuted }}>
              This sets how your trade signals are presented for this visit.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <button
                onClick={() => chooseMode('beginner')}
                className="vx-chip"
                style={{
                  padding: '22px 18px', borderRadius: 16, cursor: 'pointer', textAlign: 'left',
                  background: isDark ? 'rgba(8,13,26,0.85)' : '#f8fafc',
                  border: `1px solid ${signalMode === 'beginner' ? 'rgba(34,211,238,0.55)' : panelBrd}`,
                }}
              >
                <GraduationCap size={22} color={CYAN} />
                <div style={{ fontSize: 15.5, fontWeight: 700, color: textMain, margin: '10px 0 5px' }}>Beginner</div>
                <div style={{ fontSize: 12, color: textMuted, lineHeight: 1.5 }}>
                  Simple signal cards — clear entry, stop loss, target and a plain-language reason.
                </div>
              </button>

              <button
                onClick={() => chooseMode('advanced')}
                className="vx-chip"
                style={{
                  padding: '22px 18px', borderRadius: 16, cursor: 'pointer', textAlign: 'left',
                  background: isDark ? 'rgba(8,13,26,0.85)' : '#f8fafc',
                  border: `1px solid ${signalMode === 'advanced' ? 'rgba(34,211,238,0.55)' : panelBrd}`,
                }}
              >
                <TrendingUp size={22} color="#a78bfa" />
                <div style={{ fontSize: 15.5, fontWeight: 700, color: textMain, margin: '10px 0 5px' }}>Advanced</div>
                <div style={{ fontSize: 12, color: textMuted, lineHeight: 1.5 }}>
                  Full technical breakdown — EMA/Supertrend trend, RSI &amp; MACD, VWAP, breakout structure, RR and risk.
                </div>
              </button>
            </div>

            {user && (
              <p style={{ margin: '18px 0 0', fontSize: 11.5, color: textMuted }}>
                Your choice is saved to your profile ({signalMode} is your current level).
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
