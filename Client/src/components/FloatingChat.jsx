'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useWebSocket } from '@/context/WebSocketContext';
import { useScreenShare } from '@/context/ScreenShareContext';
import SignalCard from '@/components/SignalCard';
import AdvancedSignalCard from '@/components/AdvancedSignalCard';
import { useSignalMode } from '@/hooks/useSignalMode';
import { ensureSession as ensureChatSession, appendMessage as appendChatMessage } from '@/services/chatLogService';

export default function FloatingChat({ onClose }) {
  const {
    tabId,
    sendMessage: wsSend,
    addMessage,
    messages:    wsMessages,
    isThinking,
  } = useWebSocket();

  const { isSharing, captureFrame } = useScreenShare();

  // Inherit the beginner/advanced choice made on the full /ai-visual page.
  // The popout never re-prompts — the full-page modal is the single source
  // of the choice; this hook just reads (and defensively seeds) it.
  const { mode: signalMode } = useSignalMode();

  const [input,          setInput]          = useState('');
  const [showHistory,    setShowHistory]    = useState(false);
  const [history,        setHistory]        = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [activeSession,  setActiveSession]  = useState(null);
  const [activeSymbol,   setActiveSymbol]   = useState('');

  const messagesEndRef = useRef(null);
  const dropdownRef    = useRef(null);
  const inputRef       = useRef(null);

  // ── Scroll to bottom on new messages or thinking state change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [wsMessages, isThinking]);

  // ── Restore session from sessionStorage on mount
  useEffect(() => {
    const sid = sessionStorage.getItem('volnexis_sessionId');
    const sym = sessionStorage.getItem('volnexis_sessionSymbol');
    if (sid) {
      setActiveSession(sid);
      if (sym) setActiveSymbol(sym);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowHistory(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const getTodayFullDate = () => new Date().toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  // ── Ensure session exists in sessionStorage + MongoDB
  const ensureSession = useCallback(async (sym, firstMessage = '') => {
    const resolvedSym = sym || activeSymbol || 'GENERAL';
    sessionStorage.setItem('volnexis_sessionSymbol', resolvedSym);
    setActiveSymbol(resolvedSym);
    const { aiid } = await ensureChatSession({ firstMessage });
    setActiveSession(aiid);
    return aiid;
  }, [activeSymbol]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try { setHistory([]); } catch { setHistory([]); } finally { setLoadingHistory(false); }
  }, [activeSymbol]);

  const loadSession = (sid) => {
    setActiveSession(sid);
    sessionStorage.setItem('volnexis_sessionId', sid);
    setShowHistory(false);
  };

  const startNewConversation = () => {
    sessionStorage.removeItem('volnexis_sessionId');
    sessionStorage.removeItem('volnexis_sessionSymbol');
    setActiveSession(null);
    setActiveSymbol('');
    setShowHistory(false);
    wsSend({ type: 'clear_context', tabId });
  };

  const toggleHistory = () => {
    if (!showHistory) loadHistory();
    setShowHistory(v => !v);
  };

  const GREETINGS    = /^(hi|hello|hey|hii|helo|sup|yo|namaste|hola)[\s!.]*$/i;
  const SIMPLE_CHAT  = /^(how are you|what can you do|who are you|what is this|help)[\s?!.]*$/i;

  // ── Send message — handles both plain text and "Analyse SYMBOL" detection
  const handleSend = async (text) => {
    const trimmed = (text ?? input).trim();
    if (!trimmed || isThinking) return;

    // Detect "SYMBOL" bare ticker or "Analyse SYMBOL" — route to analyze_trade
    const analyseMatch = trimmed.match(/^(?:analyse|analyze)\s+([A-Z0-9&_-]{2,20})$/i);
    const bareTickerMatch = !analyseMatch && /^[A-Z]{2,12}$/.test(trimmed);

    // Show user bubble immediately
    addMessage({
      role:      'user',
      content:   trimmed,
      timestamp: Date.now(),
    });
    setInput('');
    inputRef.current?.focus();

    // Handle greetings locally — no WebSocket call needed
    if (GREETINGS.test(trimmed)) {
      setTimeout(() => addMessage({
        role:      'assistant',
        content:   "Hey! 👋 Share your screen with a stock chart and ask me anything — \"should I buy?\", \"what's the trend?\", or just type a symbol like RELIANCE.",
        timestamp: Date.now(),
      }), 400);
      return;
    }

    if (SIMPLE_CHAT.test(trimmed)) {
      setTimeout(() => addMessage({
        role:      'assistant',
        content:   "I'm TradeBot — I analyze stock charts from your screen. Share your screen, open any chart on Groww/Zerodha/TradingView, and ask me about it.",
        timestamp: Date.now(),
      }), 400);
      return;
    }

    if (analyseMatch || bareTickerMatch) {
      const sym = analyseMatch ? analyseMatch[1].toUpperCase() : trimmed.toUpperCase();
      const displayText = `Analyse ${sym}`;
      const aiid = await ensureSession(sym, displayText);
      appendChatMessage(aiid, 'user', displayText).catch(() => {});
      wsSend({ type: 'analyze_trade', symbol: sym, tabId, mode: signalMode });
      return;
    }

    const aiid = await ensureSession('', trimmed);
    appendChatMessage(aiid, 'user', trimmed).catch(() => {});

    let frame = null;
    if (isSharing && captureFrame) {
      try { frame = await captureFrame(); } catch { frame = null; }
    }

    const chatHistory = wsMessages
      .filter(m => !m.hidden && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-4)
      .map(m => ({ role: m.role, content: m.content }));

    const payload = { type: 'query', text: trimmed, tabId, chatHistory, mode: signalMode };
    if (frame) payload.frame = frame;
    wsSend(payload);
  };

  // ── Derive display messages — filter hidden
  const displayMessages = wsMessages.filter(m => !m.hidden);

  const timeFmt = (ts) => {
    if (!ts) return '';
    if (typeof ts === 'string' && ts.length <= 5) return ts; // already formatted HH:MM
    return new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      width: '100%', height: '100%', minHeight: '100%', maxHeight: '100%',
      background: '#0B0F1A', fontFamily: 'system-ui,-apple-system,sans-serif',
      color: '#e2e8f0', overflow: 'hidden',
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
      boxSizing: 'border-box',
    }}>

      {/* ── HEADER ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '10px 14px',
        background: '#0B0F1A',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div style={{
            width: 30, height: 30,
            background: 'linear-gradient(135deg,#0891b2,#06b6d4)',
            borderRadius: 9,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15,
          }}>📈</div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#e6edf3', lineHeight: 1.2 }}>
              TradeBot{activeSymbol ? ` · ${activeSymbol}` : ''}
            </div>
            <div style={{ fontSize: 10, color: '#22c55e', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#22c55e', display: 'inline-block', flexShrink: 0 }} />
              Online
              {isSharing && <span style={{ fontSize: 9, color: '#f59e0b', marginLeft: 2 }}>· screen</span>}
              <span style={{ fontSize: 9, fontFamily: 'monospace', color: '#334155', marginLeft: 2 }}>
                #{tabId?.slice(0, 6)}
              </span>
            </div>
          </div>
        </div>

        <div ref={dropdownRef} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            onClick={toggleHistory}
            style={{
              background: showHistory ? '#1e293b' : '#161b22',
              border: '1px solid #334155', borderRadius: 6,
              padding: '5px 9px', color: '#94a3b8', fontSize: 11,
              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap',
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#334155', display: 'inline-block' }} />
            <span>Chats</span>
            <span style={{ fontSize: 9, color: '#475569' }}>{showHistory ? '▲' : '▼'}</span>
          </button>

          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#475569', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: '2px 5px' }}
            title="Close"
          >✕</button>

          {showHistory && (
            <div style={{
              position: 'absolute', top: 36, right: 0, width: 270,
              background: '#161b22', border: '1px solid #30363d', borderRadius: 10,
              overflow: 'hidden', zIndex: 999, boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            }}>
              <div style={{ padding: '8px 12px', borderBottom: '1px solid #1e293b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {activeSymbol ? `${activeSymbol} · History` : "Today's Chats"}
                </span>
                <span style={{ fontSize: 10, color: '#475569' }}>{getTodayFullDate()}</span>
              </div>

              <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                {loadingHistory ? (
                  <div style={{ padding: 14, textAlign: 'center', color: '#475569', fontSize: 12 }}>Loading...</div>
                ) : history.length === 0 ? (
                  <div style={{ padding: 14, textAlign: 'center', color: '#475569', fontSize: 12 }}>No past sessions found</div>
                ) : history.map((session) => {
                  const sid = session.sessionId || session._id;
                  const isCurrent = sid === activeSession;
                  return (
                    <div
                      key={String(sid)}
                      onClick={() => loadSession(sid)}
                      style={{
                        padding: '9px 12px', borderBottom: '1px solid #0f172a',
                        borderLeft: isCurrent ? '2px solid #0ea5e9' : '2px solid transparent',
                        background: isCurrent ? '#1e293b' : 'transparent', cursor: 'pointer',
                      }}
                      onMouseEnter={e => { if (!isCurrent) e.currentTarget.style.background = '#1a2233'; }}
                      onMouseLeave={e => { if (!isCurrent) e.currentTarget.style.background = 'transparent'; }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 500, color: '#e2e8f0', marginBottom: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {session.title || 'New Chat'}
                        {isCurrent && <span style={{ fontSize: 9, background: '#0ea5e9', color: 'white', padding: '1px 5px', borderRadius: 4, marginLeft: 5 }}>now</span>}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                onClick={startNewConversation}
                style={{ padding: '8px 12px', textAlign: 'center', fontSize: 12, color: '#38bdf8', fontWeight: 600, borderTop: '1px solid #1e293b', cursor: 'pointer' }}
                onMouseEnter={e => e.currentTarget.style.background = '#1e293b'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                + New Conversation
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── MESSAGES AREA ── */}
      <div style={{
        flex: 1, overflowY: 'auto', overflowX: 'hidden',
        padding: '16px 0', display: 'flex', flexDirection: 'column',
        gap: 4, minHeight: 0,
      }}>

        {/* Greeting — always shown at top */}
        <div style={{ display: 'flex', justifyContent: 'flex-start', padding: '0 12px', marginBottom: 4 }}>
          <div style={{
            background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.09)',
            borderRadius: '4px 16px 16px 16px',
            padding: '10px 14px',
            maxWidth: '85%',
            fontSize: 13,
            color: '#e2e8f0',
            lineHeight: 1.5,
          }}>
            👋 How can I help you? Share your screen and ask about any stock.
          </div>
        </div>

        {/* Push messages to bottom */}
        {(displayMessages.length > 0 || isThinking) && <div style={{ flex: 1 }} />}

        {displayMessages.map(msg => {
          const isUser     = msg.role === 'user';
          const isAnalysis = msg.type === 'analysis';
          const isError    = msg.role === 'error';

          return (
            <div
              key={msg.id}
              style={{
                display: 'flex',
                justifyContent: isUser ? 'flex-end' : 'flex-start',
                padding: '2px 12px',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: isUser ? 'flex-end' : 'flex-start', gap: 3, maxWidth: isAnalysis ? '100%' : '85%' }}>

                {isAnalysis ? (
                  signalMode === 'advanced' && msg.content?.advanced
                    ? <AdvancedSignalCard data={msg.content} />
                    : <SignalCard data={msg.content} compact />
                ) : isUser ? (
                  <div style={{
                    background: '#16a34a',
                    color: '#fff',
                    borderRadius: '16px 16px 4px 16px',
                    padding: '8px 14px',
                    fontSize: 13,
                    lineHeight: 1.4,
                    whiteSpace: 'pre-wrap',
                  }}>
                    {msg.content}
                  </div>
                ) : (
                  <div style={{
                    background: isError ? 'rgba(239,68,68,0.08)' : 'rgba(255,255,255,0.05)',
                    border: `1px solid ${isError ? 'rgba(239,68,68,0.3)' : 'rgba(255,255,255,0.09)'}`,
                    borderRadius: '4px 16px 16px 16px',
                    padding: '10px 14px',
                    fontSize: 13,
                    color: isError ? '#ef4444' : '#e2e8f0',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                  }}>
                    {msg.streaming ? (msg.content || '') + '▋' : (typeof msg.content === 'string' ? msg.content : '')}
                  </div>
                )}

                {msg.time || msg.timestamp ? (
                  <span style={{ fontSize: 10, color: '#374151' }}>{timeFmt(msg.time ?? msg.timestamp)}</span>
                ) : null}

              </div>
            </div>
          );
        })}

        {/* Typing indicator */}
        {isThinking && (
          <div style={{ display: 'flex', justifyContent: 'flex-start', padding: '2px 12px' }}>
            <div style={{
              background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)',
              borderRadius: '4px 16px 16px 16px', padding: '10px 16px',
              display: 'flex', gap: 4, alignItems: 'center',
            }}>
              {[0, 0.2, 0.4].map((d, i) => (
                <div key={i} style={{
                  width: 6, height: 6, borderRadius: '50%', background: '#64748b',
                  animation: `fc-bounce 1.2s ease-in-out ${d}s infinite`,
                }} />
              ))}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* ── SINGLE INPUT BAR ── */}
      <div style={{
        padding: '10px 12px 12px',
        borderTop: '1px solid rgba(255,255,255,0.08)',
        display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0,
        background: '#0B0F1A',
      }}>
        <input
          ref={inputRef}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(input); } }}
          placeholder="Ask about any stock or market..."
          style={{
            flex: 1,
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.10)',
            borderRadius: '20px',
            padding: '9px 16px',
            fontSize: 13,
            color: '#f1f5f9',
            outline: 'none',
            fontFamily: 'inherit',
          }}
        />
        <button
          onClick={() => handleSend(input)}
          disabled={!input.trim() || isThinking}
          style={{
            background: input.trim() && !isThinking ? '#16a34a' : 'rgba(255,255,255,0.06)',
            border: 'none', borderRadius: '50%',
            width: 36, height: 36, flexShrink: 0,
            cursor: input.trim() && !isThinking ? 'pointer' : 'default',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff', fontSize: 15,
            transition: 'background 0.15s',
          }}
        >➤</button>
      </div>

      <style>{`
        @keyframes fc-bounce {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.4; }
          40%            { transform: translateY(-6px); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
