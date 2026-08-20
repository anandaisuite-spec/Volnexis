'use client';

import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';

// ── /ws socket — market data feed (distinct from /ai-voice)
const WS_URL  = typeof window !== 'undefined'
  ? (process.env.NEXT_PUBLIC_WS_URL  ?? 'ws://localhost:3001/ws')
  : 'ws://localhost:3001/ws';

const API_URL = typeof window !== 'undefined'
  ? (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001')
  : 'http://localhost:3001';

const MarketDataContext = createContext(null);

const DEFAULT_INDICES = {
  'NIFTY 50':          null,
  'NIFTY BANK':        null,
  'INDIA VIX':         null,
  'MIDCAP 100':        null,
  'SENSEX':            null,
  'NIFTY FIN SERVICE': null,
};

const DEFAULT_SECTORS = {};

export function MarketDataProvider({ children }) {
  const [indices,    setIndices]    = useState(DEFAULT_INDICES);
  const [sectors,    setSectors]    = useState(DEFAULT_SECTORS);
  const [movers,     setMovers]     = useState({ gainers: [], losers: [], scope: 'Nifty 50' });
  const [fx,         setFx]         = useState({});            // { 'USD/INR': 83.12 }
  const [fxStale,    setFxStale]    = useState(false);
  const [connected,  setConnected]  = useState(false);
  const [snapshot,   setSnapshot]   = useState(null);          // full market_snapshot payload
  const [equityTicks, setEquityTicks] = useState({});          // { 'RELIANCE': { ltp, change, changePct, ... } }
  const [isLive,     setIsLive]     = useState(true);          // false when serving snapshot
  const [dataAsOf,   setDataAsOf]   = useState(null);          // 'HH:MM' string when closed
  const [feedState,  setFeedState]  = useState('offline');     // 'live' | 'warming_up' | 'offline'
  const [sectorBreadth, setSectorBreadth] = useState(null);    // { sectors, totals, generatedAt, isLive }

  const wsRef = useRef(null);

  useEffect(() => {
    let dead = false;
    let reconnectTimer = null;

    const connect = () => {
      if (dead) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
      };

      ws.onclose = () => {
        setConnected(false);
        if (!dead) reconnectTimer = setTimeout(connect, 4000);
      };

      ws.onerror = () => ws.close();

      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }

        switch (msg.type) {
          case 'market_snapshot':
            setSnapshot(msg.data);
            break;

          case 'INDEX_UPDATE':
            setIndices((prev) => ({
              ...prev,
              [msg.name]: { ltp: msg.ltp, change: msg.change, changePct: msg.changePct, ts: msg.ts },
            }));
            break;

          case 'SECTOR_UPDATE':
            setSectors((prev) => ({
              ...prev,
              [msg.sector]: { ltp: msg.ltp, changePct: msg.changePct, ts: msg.ts },
            }));
            break;

          case 'TOP_MOVERS':
            setMovers({ gainers: msg.gainers, losers: msg.losers, scope: msg.scope ?? 'Nifty 50' });
            break;

          case 'FX_UPDATE':
            setFx((prev) => ({
              ...prev,
              [msg.pair]: {
                value:     msg.value,
                change:    msg.change    ?? null,
                changePct: msg.changePct ?? null,
              },
            }));
            setFxStale(!!msg.stale);
            break;

          case 'EQUITY_TICK':
            setEquityTicks((prev) => ({
              ...prev,
              [msg.symbol]: {
                ltp:       msg.ltp,
                open:      msg.open,
                high:      msg.high,
                low:       msg.low,
                prevClose: msg.prevClose,
                volume:    msg.volume,
                change:    msg.change,
                changePct: msg.changePct,
                rsi:       msg.rsi,
                ema9:      msg.ema9,
                ema21:     msg.ema21,
                trend:     msg.trend,
                signal:    msg.signal,
                exchange:  msg.exchange,
                ts:        msg.ts,
              },
            }));
            break;

          case 'connection_status':
            if (msg.data?.state) setFeedState(msg.data.state);
            break;

          case 'SECTOR_BREADTH_UPDATE':
            if (Array.isArray(msg.sectors)) {
              setSectorBreadth({
                sectors:               msg.sectors,
                totalAdvancingSectors: msg.totalAdvancingSectors,
                totalDecliningSectors: msg.totalDecliningSectors,
                generatedAt:           msg.generatedAt,
                isLive:                msg.isLive,
              });
            }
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
  }, []);

  // REST polling — guaranteed fallback when WS misses a message or
  // the market opens after the client connected (index_tick arrives only
  // when Upstox sends a tick, REST exposes global.indexCache directly).
  useEffect(() => {
    const fetchLive = async () => {
      try {
        const res  = await fetch(`${API_URL}/api/market/live`);
        const data = await res.json();

        if (data.indices && Object.keys(data.indices).length > 0) {
          setIndices(prev => ({ ...prev, ...data.indices }));
        }
        if (data.sectors && Object.keys(data.sectors).length > 0) {
          setSectors(prev => ({ ...prev, ...data.sectors }));
        }
        if (data.gainers?.length > 0 || data.losers?.length > 0) {
          setMovers(prev => ({
            ...prev,
            gainers: data.gainers ?? prev.gainers,
            losers:  data.losers  ?? prev.losers,
          }));
        }
        if (data.fx?.['USD/INR']?.value) {
          setFx(prev => ({ ...prev, 'USD/INR': { value: data.fx['USD/INR'].value } }));
        }
        if (data.equities && Object.keys(data.equities).length > 0) {
          setEquityTicks(prev => ({ ...prev, ...data.equities }));
        }
        setIsLive(data.isLive !== false);
        setDataAsOf(data.dataAsOf ?? null);
        if (data.feedState) setFeedState(data.feedState);
      } catch {
        // silent — WebSocket is primary
      }
    };

    fetchLive();
    const interval = setInterval(fetchLive, 3000);
    return () => clearInterval(interval);
  }, []);

  const selectTicker = useCallback((ticker) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'select_ticker', ticker }));
    }
  }, []);

  return (
    <MarketDataContext.Provider value={{
      indices,
      sectors,
      movers,
      fx,
      fxStale,
      connected,
      snapshot,
      equityTicks,
      selectTicker,
      isLive,
      dataAsOf,
      feedState,
      sectorBreadth,
    }}>
      {children}
    </MarketDataContext.Provider>
  );
}

export const useMarketData = () => {
  const ctx = useContext(MarketDataContext);
  if (!ctx) throw new Error('useMarketData must be inside MarketDataProvider');
  return ctx;
};
