'use client';

import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';

const WebSocketContext = createContext(null);

const WS_URL = process.env.NEXT_PUBLIC_WS_URL
  ? process.env.NEXT_PUBLIC_WS_URL.replace('/ws', '/ai-voice')
  : 'ws://localhost:3001/ai-voice';

// Returns true during NSE/BSE trading hours: Mon–Fri 09:15–15:30 IST
function _isMarketOpen() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1_000);
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const h = ist.getUTCHours();
  const m = ist.getUTCMinutes();
  const mins = h * 60 + m;
  return mins >= 9 * 60 + 15 && mins < 15 * 60 + 30;
}

// Generate unique tabId for this tab — stored in sessionStorage (auto-clears on tab close)
const getTabId = () => {
  if (typeof window === 'undefined') return 'ssr';
  let tabId = sessionStorage.getItem('volnexis_tabId');
  if (!tabId) {
    tabId = crypto.randomUUID();
    sessionStorage.setItem('volnexis_tabId', tabId);
  }
  return tabId;
};

export function WebSocketProvider({ children }) {
  const tabId = getTabId();

  const [aiConnected,  setAiConnected]  = useState(false);
  const [marketOpen,   setMarketOpen]   = useState(_isMarketOpen);
  const [messages,    setMessages]      = useState([]);
  const [isThinking,  setIsThinking]    = useState(false);
  const [liveUpdate,  setLiveUpdate]    = useState(null);
  const [aiSignals,   setAiSignals]     = useState({});  // symbol → latest signal payload
  const wsRef     = useRef(null);
  const streamRef = useRef('');

  const getUserId = () => {
    try {
      const u = localStorage.getItem('volnexis_user');
      return u ? (JSON.parse(u)?.uid || 'guest') : 'guest';
    } catch { return 'guest'; }
  };

  const addMessage = useCallback((msg) => {
    setMessages((prev) => [...prev, { id: Date.now() + Math.random(), ...msg }]);
  }, []);

  const sendMessage = useCallback((msg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ ...msg, tabId }));
    }
  }, [tabId]);

  // Re-check market hours every minute
  useEffect(() => {
    const t = setInterval(() => setMarketOpen(_isMarketOpen()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let reconnectTimer = null;
    let dead = false;

    const connect = () => {
      if (dead) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        setAiConnected(true);
        // Register this tab's session with the backend
        ws.send(JSON.stringify({
          type:   'init_session',
          tabId,
          userId: getUserId(),
        }));
      };

      ws.onclose = () => {
        setAiConnected(false);
        if (!dead) reconnectTimer = setTimeout(connect, 3000);
      };

      ws.onerror = () => {
        ws.close();
      };

      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); }
        catch { return; }

        switch (msg.type) {
          case 'connected':
            addMessage({ role: 'assistant', content: msg.message });
            break;
          case 'session_ready':
            // Backend confirmed session — no UI action needed
            break;
          case 'thinking':
            setIsThinking(true);
            streamRef.current = '';
            break;
          case 'chunk':
            streamRef.current += msg.text;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.streaming) {
                return [...prev.slice(0, -1), { ...last, content: streamRef.current }];
              }
              return [...prev, { id: Date.now(), role: 'assistant', content: streamRef.current, streaming: true }];
            });
            break;
          case 'done':
            setIsThinking(false);
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last?.streaming) {
                return [...prev.slice(0, -1), { ...last, content: msg.fullText, streaming: false }];
              }
              return prev;
            });
            streamRef.current = '';
            break;
          case 'error':
            setIsThinking(false);
            addMessage({ role: 'error', content: msg.message });
            streamRef.current = '';
            break;
          case 'trade_analysis': {
            setIsThinking(false);
            const analysisData = { ...msg.data, symbol: msg.symbol };
            setMessages((prev) => [...prev, {
              id:      Date.now(),
              role:    'assistant',
              content: analysisData,
              type:    'analysis',
            }]);
            break;
          }
          case 'text_reply':
            setIsThinking(false);
            setMessages((prev) => [...prev, {
              id:        Date.now(),
              role:      'assistant',
              content:   msg.content ?? '',
              streaming: false,
            }]);
            streamRef.current = '';
            break;
          case 'live_update':
            setLiveUpdate({ symbol: msg.symbol, data: msg.data, ts: Date.now() });
            break;
          case 'AI_SIGNAL':
            setAiSignals((prev) => ({ ...prev, [msg.symbol]: msg }));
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
      if (wsRef.current) wsRef.current.close();
    };
  }, [tabId, addMessage]);

  const clearContext = useCallback(() => {
    sendMessage({ type: 'clear_context' });
  }, [sendMessage]);

  return (
    <WebSocketContext.Provider value={{
      aiConnected,
      isConnected: aiConnected,  // backward-compat alias — prefer aiConnected
      marketOpen,
      messages,
      isThinking,
      liveUpdate,
      aiSignals,
      tabId,
      sendMessage,
      addMessage,
      clearContext,
      setMessages,
    }}>
      {children}
    </WebSocketContext.Provider>
  );
}

export const useWebSocket = () => {
  const ctx = useContext(WebSocketContext);
  if (!ctx) throw new Error('useWebSocket must be used inside WebSocketProvider');
  return ctx;
};
