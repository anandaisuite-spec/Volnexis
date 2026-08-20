'use client';
import { useState, useEffect, useRef } from 'react';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { Pin, Share2, MoreHorizontal, Paperclip, Image, Mic, Send, ChevronDown } from 'lucide-react';

// ── Helpers ───────────────────────────────────────────────────────────────────

function groupByDate(sessions) {
  const groups = {};
  sessions.forEach(s => {
    const d   = new Date(s.updatedAt || s.createdAt);
    const now = new Date();
    let label;
    if (d.toDateString() === now.toDateString()) {
      label = 'Today';
    } else {
      const yesterday = new Date(now);
      yesterday.setDate(now.getDate() - 1);
      label = d.toDateString() === yesterday.toDateString()
        ? 'Yesterday'
        : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    (groups[label] = groups[label] || []).push(s);
  });
  return groups;
}

function fmtTime(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function badgeFromAccess(access) {
  return access === 'advance'
    ? { label: 'ADVANCED', type: 'analysis' }
    : { label: 'BEGINNER', type: 'buy' };
}

const popularStocks = ['TATA MOTORS', 'RELIANCE', 'NIFTY 50', 'BANKNIFTY', 'INFY', 'PAYTM', 'ZOMATO', 'ADANIPORTS', 'SBIN', 'HDFCBANK'];

// ── Component ─────────────────────────────────────────────────────────────────

export default function ChatLog() {
  const { theme }   = useTheme();
  const { user }    = useAuth();
  const isDark      = theme === 'dark';

  const [sessions,        setSessions]        = useState([]);
  const [activeAiid,      setActiveAiid]      = useState(null);
  const [activeSession,   setActiveSession]   = useState(null);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loadingConvo,    setLoadingConvo]    = useState(false);
  const [inputText,       setInputText]       = useState('');
  const [uid,             setUid]             = useState(null);
  const bottomRef = useRef(null);

  // ── Resolve uid after mount only (avoid SSR/client mismatch) ─────
  useEffect(() => {
    const resolved = user?.uid || (() => {
      try { return JSON.parse(localStorage.getItem('volnexis_user') || '{}')?.uid ?? null; }
      catch { return null; }
    })();
    setUid(resolved);
  }, [user]);

  // ── Fetch session list on mount / uid change ──────────────────────
  useEffect(() => {
    if (!uid) return;
    setLoadingSessions(true);
    fetch(`/api/chatlog/getbyid/uid/${encodeURIComponent(uid)}`)
      .then(r => r.ok ? r.json() : null)
      .then(json => {
        if (!json?.success) return;
        setSessions(json.data || []);
        if (json.data?.length) setActiveAiid(json.data[0].aiid);
      })
      .catch(() => {})
      .finally(() => setLoadingSessions(false));
  }, [uid]);

  // ── Fetch full conversation when active session changes ───────────
  useEffect(() => {
    if (!activeAiid) return;
    setLoadingConvo(true);
    fetch(`/api/chatlog/getbyid/${encodeURIComponent(activeAiid)}`)
      .then(r => r.ok ? r.json() : null)
      .then(json => { if (json?.success) setActiveSession(json.data); })
      .catch(() => {})
      .finally(() => setLoadingConvo(false));
  }, [activeAiid]);

  // ── Scroll to bottom when conversation loads ──────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession]);

  // ── Theme tokens ──────────────────────────────────────────────────
  const green       = isDark ? '#06b6d4' : '#0891b2';
  const red         = '#ef4444';
  const blue        = isDark ? '#3b82f6' : '#2563eb';
  const textMuted   = isDark ? '#8B95A5' : '#64748b';
  const borderColor = isDark ? '#1F2937' : '#e5e7eb';
  const cardStyle   = {
    background:  isDark ? '#0B0F1A' : '#ffffff',
    border:      `1px solid ${borderColor}`,
    borderRadius:'24px',
    boxShadow:   isDark ? 'none' : '0 4px 16px rgba(15,23,42,.05)',
  };

  const getBadgeStyle = (type) => {
    switch (type) {
      case 'buy':      return { bg: isDark ? 'rgba(6,182,212,0.1)' : '#cffafe',  color: green };
      case 'sell':     return { bg: isDark ? 'rgba(239,68,68,0.1)' : '#fee2e2',  color: red };
      case 'analysis': return { bg: isDark ? 'rgba(59,130,246,0.1)' : '#dbeafe', color: blue };
      default:         return { bg: isDark ? '#1c2128' : '#f1f5f9',              color: textMuted };
    }
  };

  const dateGroups = groupByDate(sessions);

  // ── No uid guard ──────────────────────────────────────────────────
  if (!uid) {
    return (
      <div style={{ background: isDark ? '#0B0E14' : '#f4f7fb', minHeight: '100vh', paddingTop: '80px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ color: textMuted, fontSize: 16 }}>Please log in to view your chat history.</p>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div style={{ background: isDark ? '#0B0E14' : '#f4f7fb', minHeight: '100vh', paddingTop: '80px', display: 'flex' }}>
      <style>{`
        .cl-layout { display: grid; grid-template-columns: 320px 1fr 300px; gap: 18px; height: calc(100vh - 80px); }
        @media (max-width: 1100px) {
          .cl-layout { grid-template-columns: 260px 1fr; height: auto; }
          .cl-right { display: none !important; }
        }
        @media (max-width: 700px) {
          .cl-layout { grid-template-columns: 1fr; height: auto; }
          .cl-left { display: none !important; }
        }
      `}</style>

      <div style={{ maxWidth: '1600px', width: '100%', margin: '0 auto', padding: '18px' }}>
        <div className="cl-layout">

          {/* ── LEFT SIDEBAR ── */}
          <div className="cl-left" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '20px 20px 12px', borderBottom: `1px solid ${borderColor}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Conversations</h2>
              <span style={{ fontSize: 12, color: textMuted }}>{sessions.length} total</span>
            </div>

            {/* Session list */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 12px 12px' }}>
              {loadingSessions && (
                <div style={{ padding: '24px', textAlign: 'center', color: textMuted, fontSize: 13 }}>Loading sessions…</div>
              )}
              {!loadingSessions && sessions.length === 0 && (
                <div style={{ padding: '24px', textAlign: 'center', color: textMuted, fontSize: 13 }}>
                  No chat history yet. Start a conversation in the AI Visual page.
                </div>
              )}
              {Object.entries(dateGroups).map(([dateLabel, group]) => (
                <div key={dateLabel}>
                  <div style={{ padding: '12px 8px 6px', fontSize: '13px', fontWeight: 700, color: textMuted }}>{dateLabel}</div>
                  {group.map(session => {
                    const { label, type } = badgeFromAccess(session.access);
                    const badge           = getBadgeStyle(type);
                    const isActive        = session.aiid === activeAiid;
                    return (
                      <div
                        key={session.aiid}
                        onClick={() => setActiveAiid(session.aiid)}
                        style={{
                          padding: '12px', borderRadius: '16px', cursor: 'pointer', marginBottom: '4px',
                          background: isActive ? (isDark ? 'rgba(6,182,212,0.08)' : '#ecfeff') : 'transparent',
                          border: isActive ? `1px solid ${isDark ? 'rgba(6,182,212,0.15)' : '#a5f3fc'}` : '1px solid transparent',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {session.title || 'Untitled Session'}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '12px', color: textMuted }}>{fmtTime(session.updatedAt)}</span>
                            <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: badge.bg, color: badge.color }}>{label}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* ── CENTER — ACTIVE CONVERSATION ── */}
          <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: '0' }}>
            {/* Header */}
            <div style={{ padding: '16px 20px', borderBottom: `1px solid ${borderColor}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                    {activeSession?.title || (loadingConvo ? 'Loading…' : 'Select a session')}
                  </h2>
                </div>
                {activeSession && (
                  <div style={{ fontSize: '12px', color: textMuted, marginTop: '4px', fontFamily: 'monospace' }}>
                    Session: <span style={{ color: blue }}>{activeSession.aiid}</span>
                    {' · '}
                    {activeSession.conversation?.length || 0} messages
                    {' · '}
                    <span style={{ color: activeSession.access === 'advance' ? '#a78bfa' : '#34d399' }}>
                      {activeSession.access === 'advance' ? 'Advanced' : 'Beginner'}
                    </span>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  padding: '8px 14px', borderRadius: '12px',
                  border: `1px solid ${borderColor}`, background: 'transparent',
                  cursor: 'pointer', fontSize: '13px', fontWeight: 600,
                  color: isDark ? '#fff' : '#334155',
                }}>
                  <Share2 size={14} /> Share
                </button>
                <button style={{
                  width: '36px', height: '36px', borderRadius: '12px',
                  border: `1px solid ${borderColor}`, background: 'transparent',
                  cursor: 'pointer', display: 'grid', placeItems: 'center', color: textMuted,
                }}>
                  <MoreHorizontal size={16} />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
              {loadingConvo && (
                <div style={{ textAlign: 'center', padding: '40px', color: textMuted, fontSize: 13 }}>Loading conversation…</div>
              )}
              {!loadingConvo && !activeSession && (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: textMuted }}>
                  <span style={{ fontSize: 40 }}>💬</span>
                  <p style={{ fontSize: 14 }}>Select a session from the sidebar to view the conversation</p>
                </div>
              )}
              {!loadingConvo && activeSession && (!activeSession.conversation || activeSession.conversation.length === 0) && (
                <div style={{ textAlign: 'center', padding: '40px', color: textMuted, fontSize: 13 }}>No messages in this session yet.</div>
              )}
              {!loadingConvo && activeSession?.conversation?.map((msg, i) => (
                <div key={i} style={{ marginBottom: '20px' }}>
                  {msg.role === 'user' ? (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end', gap: '10px' }}>
                      <div style={{ maxWidth: '70%' }}>
                        <div style={{
                          background: isDark ? '#1c2128' : '#f1f5f9',
                          border: `1px solid ${borderColor}`,
                          borderRadius: '18px 18px 4px 18px',
                          padding: '12px 16px', fontSize: '14px',
                          display: 'flex', alignItems: 'flex-end', gap: '8px', flexWrap: 'wrap',
                        }}>
                          <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.content}</span>
                          <span style={{ fontSize: '11px', color: textMuted, whiteSpace: 'nowrap', flexShrink: 0 }}>{fmtTime(msg.timestamp)} ✓✓</span>
                        </div>
                      </div>
                      <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: isDark ? '#277EFF' : '#2563eb', display: 'grid', placeItems: 'center', color: '#fff', fontWeight: 700, fontSize: '14px', flexShrink: 0 }}>
                        {user?.name?.charAt(0).toUpperCase() || 'U'}
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: green, display: 'grid', placeItems: 'center', fontSize: '18px', flexShrink: 0 }}>🤖</div>
                      <div style={{ maxWidth: '85%', flex: 1 }}>
                        <div style={{ fontSize: '14px', color: isDark ? '#e6edf3' : '#0f172a', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.6 }}>
                          {msg.content}
                        </div>
                        <div style={{ fontSize: '11px', color: textMuted, marginTop: '4px' }}>{fmtTime(msg.timestamp)}</div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            {/* Input bar — read-only history, no send */}
            <div style={{ padding: '16px 20px', borderTop: `1px solid ${borderColor}`, flexShrink: 0 }}>
              <div style={{
                display: 'flex', alignItems: 'center', gap: '10px',
                background: isDark ? '#0d1117' : '#f8fafc',
                border: `1px solid ${borderColor}`, borderRadius: '16px',
                padding: '10px 16px',
              }}>
                <input
                  type="text"
                  value={inputText}
                  onChange={e => setInputText(e.target.value)}
                  placeholder="This is a read-only history view. Use AI Visual to chat."
                  readOnly
                  style={{ flex: 1, border: 'none', background: 'transparent', fontSize: '14px', outline: 'none', color: textMuted, cursor: 'default' }}
                />
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', opacity: 0.3 }}>
                  {[Paperclip, Image, Mic].map((Icon, i) => (
                    <button key={i} disabled style={{ background: 'none', border: 'none', cursor: 'not-allowed', color: textMuted, display: 'grid', placeItems: 'center' }}>
                      <Icon size={18} />
                    </button>
                  ))}
                  <button disabled style={{ width: '38px', height: '38px', borderRadius: '12px', background: green, border: 'none', cursor: 'not-allowed', display: 'grid', placeItems: 'center', opacity: 0.4 }}>
                    <Send size={16} color="#fff" />
                  </button>
                </div>
              </div>
              <div style={{ textAlign: 'center', marginTop: '8px', fontSize: '11px', color: textMuted }}>
                Chat history is read-only. AI responses are for informational purposes only.
              </div>
            </div>
          </div>

          {/* ── RIGHT SIDEBAR ── */}
          <div className="cl-right" style={{ display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>

            {/* Session Stats */}
            <div style={{ ...cardStyle, padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0 }}>Session Stats</h3>
                <span style={{ fontSize: '12px', color: textMuted }}>All time</span>
              </div>
              {(() => {
                const total    = sessions.length;
                const beginner = sessions.filter(s => s.access !== 'advance').length;
                const advance  = sessions.filter(s => s.access === 'advance').length;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {[
                      { label: 'Total Sessions', value: total,    color: green },
                      { label: 'Beginner Mode',  value: beginner, color: '#34d399' },
                      { label: 'Advanced Mode',  value: advance,  color: '#a78bfa' },
                    ].map(item => (
                      <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 13, color: textMuted }}>{item.label}</span>
                        <strong style={{ fontSize: 20, fontWeight: 800, color: item.color }}>{item.value}</strong>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* Active session detail */}
            {activeSession && (
              <div style={{ ...cardStyle, padding: '20px' }}>
                <h3 style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 12px 0' }}>Session Detail</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {[
                    { label: 'Session ID', value: activeSession.aiid?.slice(0, 12) + '…' },
                    { label: 'Messages',   value: activeSession.conversation?.length || 0 },
                    { label: 'Mode',       value: activeSession.access === 'advance' ? 'Advanced' : 'Beginner' },
                    { label: 'Created',    value: new Date(activeSession.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) },
                    { label: 'Updated',    value: fmtTime(activeSession.updatedAt) },
                  ].map(row => (
                    <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <span style={{ color: textMuted }}>{row.label}</span>
                      <span style={{ fontWeight: 600, color: isDark ? '#e2e8f0' : '#0f172a', fontFamily: 'monospace', textAlign: 'right', maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Popular Stocks */}
            <div style={{ ...cardStyle, padding: '20px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '16px', margin: '0 0 16px 0' }}>Popular Stocks</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {popularStocks.map(stock => (
                  <span key={stock} style={{
                    padding: '6px 12px', borderRadius: '999px',
                    border: `1px solid ${borderColor}`,
                    background: isDark ? '#0d1117' : '#f8fafc',
                    fontSize: '13px', fontWeight: 700,
                    color: ['TATA MOTORS', 'RELIANCE', 'NIFTY 50', 'BANKNIFTY'].includes(stock) ? green : (isDark ? '#8B95A5' : '#334155'),
                    cursor: 'pointer',
                  }}>{stock}</span>
                ))}
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}
