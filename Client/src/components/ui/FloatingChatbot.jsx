'use client';
import { useState, useRef, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useTheme } from '@/context/ThemeContext';
import { useWebSocket } from '@/context/WebSocketContext';
import { useScreenShare } from '@/context/ScreenShareContext';
import { Send, X, Trash2, MessageSquare } from 'lucide-react';
import { ensureSession as ensureChatSession, appendMessage as appendChatMessage } from '@/services/chatLogService';

function MiniMessageContent({ content, streaming, isDark }) {
  const textColor = isDark ? '#c9d1d9' : '#374151';
  // Plain text from real AI
  if (typeof content === 'string') {
    return (
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: textColor, whiteSpace: 'pre-wrap' }}>
        {streaming ? content + '▋' : content}
      </p>
    );
  }
  return null;
}


export default function FloatingChatbot() {
  const pathname = usePathname();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const {
    tabId,
    sendMessage: wsSend,
    messages:    wsMessages,
    isThinking,
    aiConnected,
    marketOpen,
  } = useWebSocket();

  const { isSharing, captureFrame } = useScreenShare();

  const [isOpen,    setIsOpen]    = useState(false);
  const [input,     setInput]     = useState('');
  const [floatPos,  setFloatPos]  = useState({ x: null, y: null });
  const [floatSize, setFloatSize] = useState({ w: 500, h: 680 });

  const messagesEndRef    = useRef(null);
  const dragState         = useRef(null);
  const resizeState       = useRef(null);
  const widgetRef         = useRef(null);
  const aiidRef           = useRef(null);
  const wasThinkingRef    = useRef(false);
  const lastSavedAiRef    = useRef(null);

  // Initialise position bottom-right on first open
  useEffect(() => {
    if (isOpen && floatPos.x === null) {
      setFloatPos({
        x: Math.max(0, window.innerWidth  - floatSize.w - 28),
        y: Math.max(0, window.innerHeight - floatSize.h - 28),
      });
    }
  }, [isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [wsMessages, isThinking]);

  // Save AI reply on streaming-complete edge (only when not on ai-visual — that page saves its own)
  useEffect(() => {
    const justFinished = wasThinkingRef.current && !isThinking;
    wasThinkingRef.current = isThinking;
    if (!justFinished || !aiidRef.current) return;
    const lastAi = [...wsMessages].reverse().find(
      m => m.role === 'assistant' && typeof m.content === 'string' && m.content.length > 0,
    );
    if (!lastAi || String(lastAi.id).startsWith('restored-')) return;
    if (lastSavedAiRef.current === lastAi.content) return;
    lastSavedAiRef.current = lastAi.content;
    appendChatMessage(aiidRef.current, 'assistant', lastAi.content).catch(() => {});
  }, [isThinking, wsMessages]);

  // Global drag + resize handlers
  useEffect(() => {
    function onMove(e) {
      const cx = e.clientX;
      const cy = e.clientY;
      if (dragState.current) {
        const { startX, startY, origX, origY } = dragState.current;
        setFloatPos({
          x: Math.max(0, Math.min(window.innerWidth  - floatSize.w, origX + cx - startX)),
          y: Math.max(0, Math.min(window.innerHeight - floatSize.h, origY + cy - startY)),
        });
      }
      if (resizeState.current) {
        const { edge, startX, startY, origW, origH, origX, origY } = resizeState.current;
        const dx = cx - startX;
        const dy = cy - startY;
        let nw = origW, nh = origH, nx = origX, ny = origY;
        if (edge.includes('e')) nw = Math.max(320, origW + dx);
        if (edge.includes('w')) { nw = Math.max(320, origW - dx); nx = origX + origW - nw; }
        if (edge.includes('s')) nh = Math.max(380, origH + dy);
        if (edge.includes('n')) { nh = Math.max(380, origH - dy); ny = origY + origH - nh; }
        setFloatSize({ w: nw, h: nh });
        setFloatPos({ x: nx, y: ny });
      }
    }
    function onUp() {
      dragState.current = null;
      resizeState.current = null;
      document.body.style.userSelect = '';
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, [floatSize]);

  // All hooks above — safe to bail out here
  if (pathname === '/ai-visual') return null;

  const border    = isDark ? '#1F2937' : '#e5e7eb';
  const textMuted = isDark ? '#8B95A5' : '#64748b';

  function startDrag(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    document.body.style.userSelect = 'none';
    dragState.current = { startX: e.clientX, startY: e.clientY, origX: floatPos.x, origY: floatPos.y };
  }

  function startResize(e, edge) {
    e.preventDefault();
    e.stopPropagation();
    document.body.style.userSelect = 'none';
    resizeState.current = { edge, startX: e.clientX, startY: e.clientY, origW: floatSize.w, origH: floatSize.h, origX: floatPos.x, origY: floatPos.y };
  }

  async function sendMessage() {
    const trimmed = input.trim();
    if (!trimmed || isThinking) return;
    setInput('');

    const { aiid } = await ensureChatSession({ firstMessage: trimmed });
    aiidRef.current = aiid;
    appendChatMessage(aiid, 'user', trimmed).catch(() => {});

    let frame = null;
    if (isSharing && captureFrame) {
      try { frame = await captureFrame(); } catch { frame = null; }
    }

    const payload = { type: 'query', text: trimmed, tabId };
    if (frame) payload.frame = frame;
    wsSend(payload);
  }

  // Bubble button — always visible, no route guard
  const bubbleStyle = {
    position: 'fixed',
    bottom: 20,
    right: 20,
    zIndex: 9998,
    width: 54,
    height: 54,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #0891b2, #06b6d4)',
    border: 'none',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 20px rgba(6,182,212,0.45)',
    transition: 'transform 0.2s, box-shadow 0.2s',
  };

  return (
    <>
      <style>{`
        .fc-bubble:hover { transform: scale(1.08); box-shadow: 0 6px 28px rgba(6,182,212,0.6) !important; }
        .fc-rh { position: absolute; z-index: 10; }
        .fc-rh-n  { top:-4px;    left:12px;   right:12px;  height:8px;  cursor:n-resize;  }
        .fc-rh-s  { bottom:-4px; left:12px;   right:12px;  height:8px;  cursor:s-resize;  }
        .fc-rh-w  { left:-4px;   top:12px;    bottom:12px; width:8px;   cursor:w-resize;  }
        .fc-rh-e  { right:-4px;  top:12px;    bottom:12px; width:8px;   cursor:e-resize;  }
        .fc-rh-nw { top:-4px;  left:-4px;  width:16px; height:16px; cursor:nw-resize; }
        .fc-rh-ne { top:-4px;  right:-4px; width:16px; height:16px; cursor:ne-resize; }
        .fc-rh-sw { bottom:-4px; left:-4px;  width:16px; height:16px; cursor:sw-resize; }
        .fc-rh-se { bottom:-4px; right:-4px; width:16px; height:16px; cursor:se-resize; }
@keyframes fc-dot-bounce { 0%,80%,100%{transform:translateY(0)} 40%{transform:translateY(-5px)} }
        @keyframes fc-pulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:0.5;transform:scale(0.85)} }
      `}</style>

      {/* ── Always-visible bubble toggle ── */}
      <button
        className="fc-bubble"
        onClick={() => setIsOpen(o => !o)}
        style={bubbleStyle}
        title="TradeBot — AI Assistant"
      >
        {isOpen
          ? <X size={22} color="#fff" />
          : <MessageSquare size={22} color="#fff" />
        }
      </button>

      {/* ── Floating widget (only when open and positioned) ── */}
      {isOpen && floatPos.x !== null && (
        <div
          ref={widgetRef}
          style={{
            position: 'fixed',
            zIndex: 9999,
            left: floatPos.x,
            top: floatPos.y,
            width: floatSize.w,
            height: floatSize.h,
            background: isDark ? '#0d1117' : '#ffffff',
            border: `1px solid ${border}`,
            borderRadius: 20,
            boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Resize handles */}
          {['n','s','w','e','nw','ne','sw','se'].map(edge => (
            <div key={edge} className={`fc-rh fc-rh-${edge}`} onMouseDown={e => startResize(e, edge)} />
          ))}

          {/* Header — drag handle */}
          <div
            onMouseDown={startDrag}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '14px 16px', cursor: 'grab',
              background: 'linear-gradient(135deg, #0891b2, #06b6d4)',
              userSelect: 'none', flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 32, height: 32, borderRadius: 9,
                background: 'rgba(255,255,255,0.20)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16,
              }}>📈</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, color: '#fff' }}>TradeBot</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, color: aiConnected ? '#86efac' : '#fca5a5' }}>
                    ● {aiConnected ? 'Online' : 'Connecting…'}
                  </span>
                  <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.45)' }}>
                    {marketOpen ? '● Market live' : '● Market closed'}
                  </span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
              {/* Clear context */}
              <button
                onMouseDown={e => e.stopPropagation()}
                onClick={() => wsSend({ type: 'clear_context', tabId })}
                title="Clear chat"
                style={{ width: 28, height: 28, borderRadius: 7, border: 'none', background: 'rgba(255,255,255,0.18)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Trash2 size={13} color="#fff" />
              </button>

              {/* Close */}
              <button
                onMouseDown={e => e.stopPropagation()}
                onClick={() => setIsOpen(false)}
                title="Close"
                style={{ width: 28, height: 28, borderRadius: 7, border: 'none', background: 'rgba(255,255,255,0.18)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={13} color="#fff" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {wsMessages.filter(m => !m.hidden).length === 0 && !isThinking && (
              <div style={{ textAlign: 'center', marginTop: 40, color: textMuted }}>
                <div style={{ fontSize: 32, marginBottom: 10 }}>💬</div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: isDark ? '#e6edf3' : '#111827' }}>Quick Ask</div>
                <div style={{ fontSize: 12, lineHeight: 1.5 }}>Ask a quick market question without switching views.</div>
              </div>
            )}

            {wsMessages.filter(m => !m.hidden).map(msg => (
              <div key={msg.id} style={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start', gap: 8 }}>
                {msg.role === 'assistant' && (
                  <div style={{ width: 26, height: 26, borderRadius: 7, flexShrink: 0, background: 'rgba(6,182,212,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, marginTop: 2 }}>📈</div>
                )}
                <div style={{ maxWidth: '80%' }}>
                  {msg.role === 'user' ? (
                    <div style={{ padding: '9px 13px', borderRadius: '14px 14px 4px 14px', background: '#06b6d4', color: '#fff', fontSize: 13, lineHeight: 1.5 }}>{msg.content}</div>
                  ) : (
                    <div style={{ padding: '10px 13px', borderRadius: '4px 14px 14px 14px', background: isDark ? '#161b22' : '#f1f5f9', border: `1px solid ${border}`, fontSize: 13, lineHeight: 1.55, color: isDark ? '#c9d1d9' : '#374151' }}>
                      <MiniMessageContent content={msg.content} streaming={msg.streaming} isDark={isDark} />
                    </div>
                  )}
                  <div style={{ fontSize: 10, color: textMuted, marginTop: 3, textAlign: msg.role === 'user' ? 'right' : 'left' }}>{msg.time}</div>
                </div>
              </div>
            ))}

            {isThinking && wsMessages.filter(m => !m.hidden && m.role === 'assistant').length === 0 && (
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ width: 26, height: 26, borderRadius: 7, background: 'rgba(6,182,212,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>📈</div>
                <div style={{ padding: '10px 13px', borderRadius: '4px 14px 14px 14px', background: isDark ? '#161b22' : '#f1f5f9', border: `1px solid ${border}` }}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {[0, 0.2, 0.4].map((d, i) => (
                      <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: textMuted, animation: `fc-dot-bounce 1.4s infinite ease-in-out`, animationDelay: `${d}s` }} />
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div style={{ padding: '10px 12px', borderTop: `1px solid ${border}`, flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: isDark ? '#161b22' : '#f8fafc', border: `1px solid ${border}`, borderRadius: 12, padding: '7px 10px' }}>
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') sendMessage(); }}
                placeholder="Ask a quick question..."
                style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 13, color: isDark ? '#e6edf3' : '#111827', fontFamily: 'inherit' }}
              />
              <button
                onClick={sendMessage}
                disabled={!input.trim() || isThinking}
                style={{
                  width: 30, height: 30, borderRadius: 8, border: 'none', flexShrink: 0,
                  background: input.trim() && !isThinking ? '#06b6d4' : (isDark ? '#1c2128' : '#e5e7eb'),
                  cursor: input.trim() && !isThinking ? 'pointer' : 'default',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'background 0.15s',
                }}
              >
                <Send size={13} color={input.trim() && !isThinking ? '#fff' : textMuted} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
