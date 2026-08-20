'use client';
import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Loader2, X, Search } from 'lucide-react';
import { ensureSession, appendMessage as appendChatMessage } from '@/services/chatLogService';

// ── WebSocket endpoint (same as the main app) ─────────────────────
const WS_URL = (() => {
  if (typeof window === 'undefined') return 'ws://localhost:3001/ai-voice';
  const base = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:3001/ws';
  return base.replace('/ws', '/ai-voice');
})();

// Returns true during NSE/BSE trading hours: Mon–Fri 09:15–15:30 IST
function _isMarketOpen() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1_000);
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return mins >= 9 * 60 + 15 && mins < 15 * 60 + 30;
}

function getTabId() {
  if (typeof window === 'undefined') return 'ssr';
  let id = sessionStorage.getItem('volnexis_tabId');
  if (!id) { id = crypto.randomUUID(); sessionStorage.setItem('volnexis_tabId', id); }
  return id;
}

function getUserId() {
  try {
    return JSON.parse(localStorage.getItem('volnexis_user') || '{}')?.uid ?? 'guest';
  } catch { return 'guest'; }
}

function FormattedMessage({ content }) {
  const lines = content.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {lines.map((line, i) => {
        if (line.startsWith('**') && line.endsWith('**')) {
          return <div key={i} style={{ fontWeight: 700, fontSize: 12, color: '#e6edf3', marginBottom: 2 }}>{line.slice(2, -2)}</div>;
        }
        if (line.startsWith('• ') || line.startsWith('- ')) {
          return <div key={i} style={{ fontSize: 12, color: '#c9d1d9', paddingLeft: 8 }}>{line}</div>;
        }
        if (line.startsWith('📊 ') || line.startsWith('💡 ')) {
          return <div key={i} style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600, marginTop: 2 }}>{line}</div>;
        }
        if (line.startsWith('⚠️')) {
          return <div key={i} style={{ fontSize: 11, color: '#6b7280', marginTop: 4, fontStyle: 'italic' }}>{line}</div>;
        }
        if (line === '') return <div key={i} style={{ height: 4 }} />;
        return <div key={i} style={{ fontSize: 12, color: '#c9d1d9', lineHeight: 1.6 }}>{line}</div>;
      })}
    </div>
  );
}

export default function PopoutChat() {
  const [messages,    setMessages]    = useState([
    { id: 0, role: 'assistant', content: "Hi! I'm Volnexis AI 👋\nAsk me anything about stocks or market analysis!", streaming: false },
  ]);
  const [input,       setInput]       = useState('');
  const [isThinking,  setIsThinking]  = useState(false);
  const [aiConnected, setAiConnected] = useState(false);
  const [marketOpen,  setMarketOpen]  = useState(_isMarketOpen);
  const [tickerInput, setTickerInput] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const bottomRef    = useRef(null);
  const wsRef        = useRef(null);
  const streamRef    = useRef('');
  const tabId        = useRef(getTabId());
  const aiidRef      = useRef(null);  // persisted session id for chatlog

  useEffect(() => {
    const t = setInterval(() => setMarketOpen(_isMarketOpen()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  // ── WebSocket connection ─────────────────────────────────────────
  useEffect(() => {
    let dead = false;
    let reconnectTimer = null;

    const connect = () => {
      if (dead) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        setAiConnected(true);
        ws.send(JSON.stringify({ type: 'init_session', tabId: tabId.current, userId: getUserId() }));
      };

      ws.onclose = () => {
        setAiConnected(false);
        if (!dead) reconnectTimer = setTimeout(connect, 3000);
      };

      ws.onerror = () => ws.close();

      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }

        switch (msg.type) {
          case 'connected':
            // Replace the placeholder welcome with server's welcome
            setMessages([{ id: Date.now(), role: 'assistant', content: msg.message, streaming: false }]);
            break;

          case 'thinking':
            setIsThinking(true);
            streamRef.current = '';
            break;

          case 'chunk':
            streamRef.current += msg.text;
            setMessages(prev => {
              const last = prev[prev.length - 1];
              if (last?.streaming) {
                return [...prev.slice(0, -1), { ...last, content: streamRef.current }];
              }
              return [...prev, { id: Date.now(), role: 'assistant', content: streamRef.current, streaming: true }];
            });
            break;

          case 'done': {
            setIsThinking(false);
            const finalText = msg.fullText ?? streamRef.current;
            setMessages(prev => {
              const last = prev[prev.length - 1];
              if (last?.streaming) {
                return [...prev.slice(0, -1), { ...last, content: finalText, streaming: false }];
              }
              return prev;
            });
            if (aiidRef.current && finalText) {
              appendChatMessage(aiidRef.current, 'assistant', finalText).catch(() => {});
            }
            streamRef.current = '';
            break;
          }

          case 'error':
            setIsThinking(false);
            setMessages(prev => [...prev, { id: Date.now(), role: 'error', content: msg.message, streaming: false }]);
            streamRef.current = '';
            break;

          case 'context_cleared':
            setMessages([]);
            break;

          default:
            break;
        }
      };
    };

    connect();
    return () => {
      dead = true;
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  // ── Send message ─────────────────────────────────────────────────
  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || isThinking) return;
    setInput('');
    setMessages(prev => [...prev, { id: Date.now(), role: 'user', content: text, streaming: false }]);

    const { aiid } = await ensureSession({ firstMessage: text });
    aiidRef.current = aiid;
    appendChatMessage(aiid, 'user', text).catch(() => {});

    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'query', text, tabId: tabId.current }));
    } else {
      setMessages(prev => [...prev, { id: Date.now(), role: 'error', content: 'Not connected — please wait and retry.', streaming: false }]);
    }
  }, [input, isThinking]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  // ── Analyze tickers ──────────────────────────────────────────────
  const analyzeTickers = useCallback(async () => {
    const tickers = tickerInput.trim();
    if (!tickers || isAnalyzing || isThinking) return;
    setTickerInput('');
    const sym = tickers.split(/[,\s]+/).filter(Boolean).map(t => t.toUpperCase()).join(', ');
    const displayText = `Analyze: ${sym}`;
    setMessages(prev => [...prev, { id: Date.now(), role: 'user', content: displayText, streaming: false }]);
    setIsAnalyzing(true);

    const { aiid } = await ensureSession({ firstMessage: displayText });
    aiidRef.current = aiid;
    appendChatMessage(aiid, 'user', displayText).catch(() => {});

    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      const firstTicker = tickers.split(/[,\s]+/).filter(Boolean)[0].toUpperCase();
      ws.send(JSON.stringify({ type: 'analyze_trade', symbol: firstTicker, tabId: tabId.current }));
    } else {
      setMessages(prev => [...prev, { id: Date.now(), role: 'error', content: 'Not connected — please wait and retry.', streaming: false }]);
    }
    setIsAnalyzing(false);
  }, [tickerInput, isAnalyzing, isThinking]);

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100vh',
      background: '#0B0F1A', fontFamily: 'Inter, system-ui, sans-serif', overflow: 'hidden',
    }}>
      <style>{`
        * { box-sizing: border-box; }
        body { margin: 0; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: #1F2937; border-radius: 2px; }
        @keyframes blink { 0%,100%{opacity:0.2} 50%{opacity:1} }
        @keyframes spin  { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
        .po-send:hover { opacity: 0.88; }
        textarea:focus { border-color: rgba(6,182,212,0.4) !important; }
      `}</style>

      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '11px 14px', borderBottom: '1px solid #1F2937',
        background: '#060910', flexShrink: 0,
      }}>
        <div style={{
          width: 30, height: 30, borderRadius: 9, flexShrink: 0,
          background: 'linear-gradient(135deg, #0891b2, #06b6d4)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15,
        }}>📈</div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e6edf3' }}>Volnexis AI</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 10, color: aiConnected ? '#22c55e' : '#ef4444', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: aiConnected ? '#22c55e' : '#ef4444', display: 'inline-block' }} />
              {aiConnected ? 'Online' : 'Connecting…'}
            </span>
            <span style={{ fontSize: 10, color: '#6b7280' }}>
              {marketOpen ? '● Market live' : '● Market closed'}
            </span>
          </div>
        </div>
        <button
          onClick={() => window.close()}
          title="Close"
          style={{
            marginLeft: 'auto',
            background: 'rgba(239,68,68,0.10)', border: '1px solid rgba(239,68,68,0.25)',
            borderRadius: 7, width: 28, height: 28,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: '#ef4444', transition: 'background 0.15s',
          }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(239,68,68,0.22)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(239,68,68,0.10)'}
        >
          <X size={13} />
        </button>
      </div>

      {/* Messages */}
      <div style={{
        flex: 1, overflowY: 'auto', padding: '12px 12px 8px',
        display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        {messages.map((msg) => (
          <div key={msg.id} style={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start' }}>
            {msg.role !== 'user' && (
              <div style={{
                width: 22, height: 22, borderRadius: 6, flexShrink: 0, marginRight: 7, marginTop: 2,
                background: 'rgba(6,182,212,0.15)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11,
              }}>📈</div>
            )}
            <div style={{
              maxWidth: '82%',
              padding: '9px 12px',
              borderRadius: msg.role === 'user' ? '13px 13px 4px 13px' : '4px 13px 13px 13px',
              background: msg.role === 'user' ? '#1c2128' : msg.role === 'error' ? '#1c0a0a' : '#0d1117',
              border: `1px solid ${msg.role === 'user' ? '#2d3748' : msg.role === 'error' ? 'rgba(239,68,68,0.3)' : '#1F2937'}`,
              fontSize: 12, lineHeight: 1.6,
            }}>
              {msg.role === 'user'
                ? <span style={{ color: '#e6edf3' }}>{msg.content}</span>
                : msg.role === 'error'
                ? <span style={{ color: '#ef4444' }}>{msg.content}</span>
                : <FormattedMessage content={msg.content} />
              }
              {msg.streaming && <span style={{ animation: 'blink 1s infinite', marginLeft: 2 }}>▋</span>}
            </div>
          </div>
        ))}

        {isThinking && !messages[messages.length - 1]?.streaming && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, paddingLeft: 29 }}>
            <div style={{ padding: '9px 13px', borderRadius: '4px 13px 13px 13px', background: '#0d1117', border: '1px solid #1F2937' }}>
              <div style={{ display: 'flex', gap: 4 }}>
                {[0, 0.2, 0.4].map((d, i) => (
                  <span key={i} style={{
                    width: 5, height: 5, borderRadius: '50%', background: '#06b6d4',
                    display: 'inline-block', opacity: 0.6,
                    animation: `blink 1.2s ease-in-out ${d}s infinite`,
                  }} />
                ))}
              </div>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Ticker Analyzer */}
      <div style={{
        padding: '7px 12px', borderTop: '1px solid #1F2937',
        display: 'flex', gap: 6, alignItems: 'center',
        background: 'rgba(6,182,212,0.03)', flexShrink: 0,
      }}>
        <Search size={11} color="#8B95A5" style={{ flexShrink: 0 }} />
        <input
          value={tickerInput}
          onChange={e => setTickerInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && analyzeTickers()}
          placeholder="RELIANCE, INFY, TCS..."
          style={{
            flex: 1, background: 'transparent', border: 'none', outline: 'none',
            fontSize: 11, color: '#e6edf3', fontFamily: 'inherit',
          }}
        />
        <button
          onClick={analyzeTickers}
          disabled={!tickerInput.trim() || isAnalyzing || isThinking}
          style={{
            padding: '4px 10px', flexShrink: 0,
            background: tickerInput.trim() && !isAnalyzing && !isThinking ? 'rgba(6,182,212,0.15)' : 'transparent',
            border: `1px solid ${tickerInput.trim() && !isAnalyzing && !isThinking ? 'rgba(6,182,212,0.4)' : '#1F2937'}`,
            borderRadius: 6, fontSize: 11, fontWeight: 600,
            color: tickerInput.trim() && !isAnalyzing && !isThinking ? '#06b6d4' : '#8B95A5',
            cursor: tickerInput.trim() && !isAnalyzing && !isThinking ? 'pointer' : 'not-allowed',
            transition: 'all 0.15s',
          }}
        >
          {isAnalyzing ? 'Analyzing...' : 'Analyze'}
        </button>
      </div>

      {/* Input */}
      <div style={{ padding: '10px 12px', borderTop: '1px solid #1F2937', flexShrink: 0, background: '#060910' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#0d1117', border: '1px solid #1F2937', borderRadius: 11, padding: '7px 8px 7px 12px', transition: 'border-color 0.2s' }}>
          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about stocks, market..."
            rows={1}
            style={{
              flex: 1, border: 'none', outline: 'none', resize: 'none', background: 'transparent',
              fontSize: 13, color: '#e6edf3', fontFamily: 'inherit',
              paddingTop: 2, paddingBottom: 2, maxHeight: 80, overflowY: 'auto',
            }}
            onInput={e => { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 80) + 'px'; }}
          />
          <button
            className="po-send"
            onClick={sendMessage}
            disabled={!input.trim() || isThinking}
            style={{
              width: 32, height: 32, borderRadius: 8, border: 'none', flexShrink: 0,
              background: input.trim() && !isThinking ? '#06b6d4' : '#1c2128',
              cursor: input.trim() && !isThinking ? 'pointer' : 'default',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'background 0.15s',
            }}
          >
            {isThinking
              ? <Loader2 size={13} color="#06b6d4" style={{ animation: 'spin 1s linear infinite' }} />
              : <Send size={13} color={input.trim() ? '#fff' : '#4b5563'} />
            }
          </button>
        </div>
        <div style={{ textAlign: 'center', fontSize: 9, color: '#374151', marginTop: 5 }}>
          Not financial advice · Volnexis AI
        </div>
      </div>
    </div>
  );
}
