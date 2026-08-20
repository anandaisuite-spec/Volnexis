'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { useMarketData } from '@/context/MarketDataContext';
import { useWebSocket } from '@/context/WebSocketContext';
import MarketOverviewChart from '@/components/MarketOverviewChart';
import IntradayPicks from '@/components/IntradayPicks';
import SectorPulse from '@/components/SectorPulse';
import MarketAction from '@/components/MarketAction';
import TickerMarquee from '@/components/TickerMarquee';
import Footer from '@/components/Footer';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// Watchlist symbols — labels are derived live from AI signals, not hardcoded.
const watchlist = [
  { symbol: 'RELIANCE' },
  { symbol: 'TMPV' },
  { symbol: 'INFY' },
  { symbol: 'ETERNAL' },
];

function fmt(v) {
  if (v == null) return '—';
  return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function fmtPct(v) {
  if (v == null) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

// Zone → center color: green (greed/bullish), slate (neutral), red (fear).
function zoneColor(score) {
  if (score == null) return '#94a3b8';
  if (score >= 60) return '#22c55e';
  if (score >= 40) return '#94a3b8';
  return '#ef4444';
}

// MarketSentimentDonut — composite score + REAL advancer/decliner breadth.
// Fetches /api/market/sentiment (poll every 60s). No fabricated percentages:
// the donut segments are actual up/flat/down breadth (relabeled Advancing /
// Flat / Declining), and the info line states only what IS, from real numbers.
function MarketSentimentDonut({ isDark }) {
  const [sentiment, setSentiment] = useState(undefined);   // undefined=loading, null=unavailable

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch(`${API_BASE}/api/market/sentiment`)
        .then((r) => r.json())
        .then((d) => { if (alive) setSentiment(d?.success ? d : null); })
        .catch(() => { if (alive) setSentiment(null); });
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const textColor   = isDark ? '#e6edf3' : '#0f172a';
  const innerBg     = isDark ? '#0B0F1A'  : '#ffffff';
  const rowDivider  = isDark ? 'rgba(255,255,255,0.07)' : '#edf2f7';
  const infoBg      = isDark ? 'rgba(148,163,184,0.08)' : '#f8fafc';
  const infoBorder  = isDark ? 'rgba(148,163,184,0.20)' : '#e2e8f0';

  const Header = (
    <>
      <h3 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: 700, color: textColor }}>
        Market Sentiment
      </h3>
      <p style={{ margin: '0 0 0', fontSize: '13px', color: '#64748b' }}>
        Breadth-weighted market mood.
      </p>
    </>
  );

  // Honest states: loading and unavailable (never a disguised default 50).
  if (sentiment === undefined) {
    return (
      <div>
        {Header}
        <p style={{ color: '#64748b', fontSize: '13px', marginTop: '18px' }}>Loading sentiment…</p>
      </div>
    );
  }
  if (sentiment === null) {
    return (
      <div>
        {Header}
        <p style={{ color: '#64748b', fontSize: '13px', marginTop: '18px' }}>Sentiment unavailable.</p>
      </div>
    );
  }

  const { score, zone, breadthPct, components } = sentiment;
  const color = zoneColor(score);
  const hasBreadth = breadthPct != null;
  const up   = breadthPct?.up   ?? 0;
  const flat = breadthPct?.flat ?? 0;
  const down = breadthPct?.down ?? 0;

  // Donut = real up/flat/down breadth (green / slate / red). When breadth
  // itself is unavailable, {up:0,flat:0,down:0} would degenerate the
  // conic-gradient to 100% red ("all declining") — a fabricated signal.
  // Render a flat neutral ring instead, honestly showing "no breadth data".
  const conicBg = hasBreadth
    ? `conic-gradient(#22c55e 0 ${up}%, #cbd5e1 ${up}% ${up + flat}%, #ef4444 ${up + flat}% 100%)`
    : '#cbd5e1';

  // Factual info line, real numbers only, clauses omitted if unavailable.
  const b = components?.breadth;
  const v = components?.volatility;
  const n = components?.news;
  const infoParts = [];
  if (b?.available) {
    const total = b.advancers + b.decliners + b.flat;
    infoParts.push(`${b.advancers} of ${total} tracked stocks advancing`);
  }
  if (v?.available && v.vix != null) infoParts.push(`India VIX ${v.vix}`);
  if (n?.available && n.articleCount > 0) infoParts.push(`based on ${n.articleCount} headlines`);
  const infoLine = infoParts.join(' · ');

  return (
    <div>
      {Header}

      {/* Breadth donut — real advancing/flat/declining split */}
      <div style={{
        width: '220px', height: '220px', borderRadius: '50%',
        background: conicBg,
        display: 'grid', placeItems: 'center',
        margin: '8px auto 10px',
      }}>
        <div style={{
          width: '172px', height: '172px', borderRadius: '50%',
          background: innerBg,
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column',
          boxShadow: `inset 0 0 0 1px ${isDark ? 'rgba(255,255,255,0.06)' : '#eef2f7'}`,
        }}>
          <span style={{ color, fontSize: '54px', fontWeight: 800, lineHeight: 1, marginBottom: '6px' }}>
            {score}
          </span>
          <span style={{ fontSize: '15px', fontWeight: 600, color }}>
            {zone}
          </span>
        </div>
      </div>

      {/* Three rows — REAL breadth, not opinion. '—' (not 0%) when breadth
          itself is unavailable — a real 0% and "no data" must never look the same. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '10px', padding: '0 6px' }}>
        {[
          { label: 'Advancing', pct: up,   color: '#22c55e' },
          { label: 'Flat',      pct: flat, color: '#cbd5e1' },
          { label: 'Declining', pct: down, color: '#ef4444' },
        ].map(({ label, pct, color: c }, index, arr) => (
          <div key={label} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '10px 0',
            borderBottom: index < arr.length - 1 ? `1px solid ${rowDivider}` : 'none',
            fontSize: '14px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: 9, height: 9, borderRadius: '50%', background: hasBreadth ? c : '#cbd5e1', flexShrink: 0 }} />
              <span style={{ color: textColor }}>{label}</span>
            </div>
            <span style={{ fontWeight: 600, color: hasBreadth ? textColor : '#94a3b8' }}>{hasBreadth ? `${pct}%` : '—'}</span>
          </div>
        ))}
      </div>

      {/* Info box — factual, present-tense only */}
      {infoLine && (
        <div style={{
          marginTop: '16px', padding: '16px',
          borderRadius: '18px',
          background: infoBg,
          border: `1px solid ${infoBorder}`,
        }}>
          <p style={{ margin: 0, fontSize: '12px', color: '#64748b', lineHeight: 1.5 }}>
            {infoLine}
          </p>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const { theme } = useTheme();
  const { user, loading } = useAuth();
  const router = useRouter();
  const isDark = theme === 'dark';

  const { indices, sectors, movers, fx, fxStale, connected, equityTicks } = useMarketData();
  const { aiSignals } = useWebSocket();

  const [fng, setFng] = useState({ score: null, zone: null, articles: [] });
  const [marketAlerts, setMarketAlerts] = useState(null);   // null=loading, []=empty
  const [tradeStats, setTradeStats] = useState(null);

  useEffect(() => {
    if (!loading && !user) router.push('/');
  }, [user, loading, router]);

  // Fear-greed headlines still drive the News section (separate from the
  // sentiment card, which now fetches /api/market/sentiment on its own).
  useEffect(() => {
    fetch(`${API_BASE}/api/news/fear-greed`)
      .then((r) => r.json())
      .then((d) => { if (d.success) setFng(d.data); })
      .catch(() => {});
  }, []);

  // Market-moving alerts — economy/policy headlines + upcoming high-impact
  // events. Fetch on mount + every 10 min (matches the server cache TTL).
  useEffect(() => {
    const load = () => {
      fetch(`${API_BASE}/api/news/market-alerts`)
        .then((r) => r.json())
        .then((d) => { if (d?.success) setMarketAlerts(d.alerts ?? []); })
        .catch(() => setMarketAlerts([]));
    };
    load();
    const id = setInterval(load, 10 * 60_000);
    return () => clearInterval(id);
  }, []);

  // Real trade stats from the Mongo Trade model (chat-logged positions)
  useEffect(() => {
    const load = () => {
      fetch(`${API_BASE}/api/trades/stats`)
        .then((r) => r.json())
        .then((d) => { if (d.success) setTradeStats(d.data); })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, []);

  if (loading || !user) return null;

  const green = isDark ? '#22c55e' : '#16a34a';
  const red = '#ef4444';
  const textMuted = isDark ? '#8B95A5' : '#64748b';
  const borderColor = isDark ? '#1F2937' : '#e5e7eb';

  const cardStyle = {
    background: isDark ? '#0B0F1A' : '#ffffff',
    border: `1px solid ${isDark ? '#1F2937' : 'rgba(229,231,235,0.8)'}`,
    borderRadius: '28px',
    boxShadow: isDark ? 'none' : '0 10px 30px rgba(15,23,42,.06)',
  };

  const pageStyle = {
    background: isDark ? '#0B0E14' : '#f4f7fb',
    color: isDark ? '#e6edf3' : '#0f172a',
    minHeight: '100vh',
    padding: 0,
    paddingTop: '80px',
  };

  const innerCardStyle = {
    background: isDark ? '#0d1117' : '#fff',
    border: `1px solid ${borderColor}`,
    borderRadius: '18px',
  };

  // ── Ticker bar items — live indices + USD/INR ──────────────────────
  const INDEX_TICKER_KEYS = ['NIFTY 50', 'SENSEX', 'NIFTY BANK', 'MIDCAP 100', 'INDIA VIX'];
  const tickerItems = [
    ...INDEX_TICKER_KEYS.map((name) => {
      const d = indices[name];
      const pct = d?.changePct ?? null;
      return {
        name,
        price: d?.ltp != null ? fmt(d.ltp) : '—',
        change: pct != null ? fmtPct(pct) : '—',
        up: pct != null ? pct >= 0 : true,
      };
    }),
    {
      name: 'USD/INR',
      price: fx['USD/INR'] != null ? fmt(fx['USD/INR']?.value ?? fx['USD/INR']) : '—',
      change: fxStale ? 'delayed' : '',
      up: true,
    },
  ];

  // ── Quick Indices list ────────────────────────────────────────────
  const quickIndices = INDEX_TICKER_KEYS.map((name) => {
    const d = indices[name];
    const pct = d?.changePct ?? null;
    return {
      name,
      value: d?.ltp != null ? `${fmt(d.ltp)}  ${fmtPct(pct)}` : '—',
      up: pct != null ? pct >= 0 : true,
    };
  });

  // aiSignals is { symbol: payload } — convert to array for rendering
  const aiSignalList = Object.values(aiSignals ?? {});

  // ── Market-moving alerts (economy/policy news + high-impact events) ─
  // Sourced from /api/news/market-alerts — no AI signals here; alerts and
  // AI trade signals are separate concerns now.
  const alertItems = (marketAlerts ?? []).map((a) => {
    if (a.type === 'event') {
      const when = a.daysAway === 0 ? 'Today'
        : `in ${a.daysAway} day${a.daysAway === 1 ? '' : 's'}`;
      return { text: `📅 ${a.text} · ${when}`, kind: 'event' };
    }
    return { text: a.text, kind: 'news' };
  });

  // ── News from fear-greed articles ────────────────────────────────
  const newsItems = (fng.articles ?? []).slice(0, 4).map((a) => ({
    text: a.title,
    good: fng.score != null ? fng.score >= 50 : true,
  }));

  // ── AI trade signals from live aiSignals ─────────────────────────
  // AI_SIGNAL payload (symbolTracker, math-only): symbol, signal, rsi, trend,
  // macd, ema20, ema50, atr, ltp, stopLoss, target, rr, volumeSpike, ts
  const liveSignals = aiSignalList.slice(0, 3).map((s) => {
    const noteParts = [];
    if (s.rsi   != null) noteParts.push(`RSI ${Number(s.rsi).toFixed(1)}`);
    if (s.trend)         noteParts.push(`Trend: ${s.trend}`);
    if (s.rr    != null) noteParts.push(`RR ${s.rr}`);
    if (s.volumeSpike)   noteParts.push('Volume spike');
    return {
      type:       (s.signal ?? s.action ?? 'WAIT').toUpperCase(),
      confidence: s.confidence != null ? `${s.confidence}%` : '—',
      stock:      s.symbol ?? '—',
      entry:      s.ltp      != null ? `₹${Number(s.ltp).toLocaleString('en-IN')}`      : '—',
      target:     s.target   != null ? `₹${Number(s.target).toLocaleString('en-IN')}`   : '—',
      stopLoss:   s.stopLoss != null ? `₹${Number(s.stopLoss).toLocaleString('en-IN')}` : '—',
      risk:       s.risk ?? '—',
      note:       s.explanation ?? s.note ?? s.reason ?? noteParts.join(' · '),
    };
  });

  const displaySignals = liveSignals;

  // ── Watchlist — live prices from equityTicks (WS) or REST equities ──
  // Label comes from the live AI_SIGNAL for that symbol (signal · RSI · trend);
  // symbols the tracker doesn't scan show '—' rather than a canned string.
  const watchlistData = watchlist.map((w) => {
    const tick      = equityTicks?.[w.symbol];
    const ltp       = tick?.ltp ?? null;
    const changePct = tick?.changePct ?? null;

    const sig = aiSignals?.[w.symbol];
    let meta = '—';
    if (sig) {
      const parts = [(sig.signal ?? 'WAIT').toUpperCase()];
      if (sig.rsi != null) parts.push(`RSI ${Number(sig.rsi).toFixed(1)}`);
      if (sig.trend)       parts.push(String(sig.trend).toUpperCase());
      meta = parts.join(' · ');
    }

    return {
      ...w,
      meta,
      price:  ltp       != null ? `₹${fmt(ltp)}`          : null,
      change: changePct != null ? fmtPct(changePct)        : null,
      up:     changePct != null ? changePct >= 0            : null,
    };
  });

  return (
    <div style={pageStyle}>
      <style>{`
        @media (max-width: 1200px) {
          .dash-main-grid { grid-template-columns: 1fr !important; }
          .dash-overview-grid { grid-template-columns: 1fr !important; }
          .dash-signals-grid { grid-template-columns: 1fr !important; }
          .dash-visual-grid { grid-template-columns: 1fr !important; }
          .dash-perf-grid { grid-template-columns: 1fr !important; }
        }
        @media (max-width: 700px) {
          .dash-mini-grid { grid-template-columns: 1fr !important; }
          .dash-perf-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>

      {/* ── TICKER BAR ── */}
      <div style={{
        position: 'relative',
        overflow: 'hidden',
        padding: '9px 0',
        width: '100%',
        background: isDark
          ? 'linear-gradient(135deg, rgba(15,20,40,0.72) 0%, rgba(25,35,65,0.60) 50%, rgba(15,20,40,0.72) 100%)'
          : 'linear-gradient(135deg, rgba(255,255,255,0.78) 0%, rgba(240,245,255,0.65) 50%, rgba(255,255,255,0.78) 100%)',
        backdropFilter: 'blur(24px) saturate(180%)',
        WebkitBackdropFilter: 'blur(24px) saturate(180%)',
        borderTop: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.9)'}`,
        borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.04)' : 'rgba(200,210,230,0.5)'}`,
        boxShadow: isDark
          ? 'inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 32px rgba(0,0,0,0.4)'
          : 'inset 0 1px 0 rgba(255,255,255,1), 0 8px 32px rgba(15,23,42,0.08)',
      }}>
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: '-40px', left: '15%', width: '200px', height: '120px', borderRadius: '50%', background: isDark ? 'rgba(39,126,255,0.12)' : 'rgba(39,126,255,0.08)', filter: 'blur(32px)' }} />
          <div style={{ position: 'absolute', top: '-30px', left: '50%', width: '180px', height: '100px', borderRadius: '50%', background: isDark ? 'rgba(34,197,94,0.10)' : 'rgba(22,163,74,0.07)', filter: 'blur(28px)' }} />
          <div style={{ position: 'absolute', top: '-40px', right: '12%', width: '160px', height: '110px', borderRadius: '50%', background: isDark ? 'rgba(139,92,246,0.10)' : 'rgba(99,102,241,0.06)', filter: 'blur(30px)' }} />
        </div>

        <TickerMarquee tickerItems={tickerItems} isDark={isDark} green={green} red={red} />
      </div>

      <div style={{ maxWidth: '1600px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px', padding: '18px' }}>

        {/* ── MAIN 2-COLUMN GRID ── */}
        <div className="dash-main-grid" style={{ display: 'grid', gridTemplateColumns: '1.45fr 0.72fr', gap: '18px' }}>

          {/* ── LEFT STACK ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

            {/* MARKET OVERVIEW */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <MarketOverviewChart />
            </section>

            {/* AI TRADE SIGNALS */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>AI Trade Signals</h2>
              <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 18px 0' }}>
                Live signals from AI analysis.
              </p>

              {displaySignals.length === 0 && (
                <p style={{ color: textMuted, fontSize: '13px', margin: 0 }}>
                  Waiting for AI signals — the tracker scans 8 symbols continuously and signals appear here as they&apos;re generated.
                </p>
              )}

              <div className="dash-signals-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
                {displaySignals.map((s, idx) => (
                  <div key={`${s.stock}-${idx}`} style={{
                    borderRadius: '24px', padding: '22px',
                    borderTop: `4px solid ${s.type === 'BUY' ? green : red}`,
                    borderRight: `1px solid ${borderColor}`,
                    borderBottom: `1px solid ${borderColor}`,
                    borderLeft: `1px solid ${borderColor}`,
                    background: isDark ? '#0d1117' : '#fff',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '8px',
                        padding: '8px 12px', borderRadius: '999px',
                        fontSize: '12px', fontWeight: 800, letterSpacing: '0.04em',
                        background: s.type === 'BUY' ? (isDark ? 'rgba(34,197,94,0.1)' : '#ecfdf5') : (isDark ? 'rgba(239,68,68,0.1)' : '#fef2f2'),
                        color: s.type === 'BUY' ? green : red,
                      }}>{s.type}</span>
                      <strong style={{ color: s.type === 'BUY' ? green : red, fontSize: '14px' }}>{s.confidence} Confidence</strong>
                    </div>

                    <h3 style={{ fontSize: '20px', margin: '0 0 14px 0', letterSpacing: '-0.02em' }}>{s.stock}</h3>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
                      {[
                        { label: 'Entry',     value: s.entry },
                        { label: 'Target',    value: s.target },
                        { label: 'Stop Loss', value: s.stopLoss },
                        { label: 'Risk',      value: s.risk },
                      ].map(b => (
                        <div key={b.label} style={{
                          background: isDark ? '#0B0E14' : '#f8fafc',
                          border: `1px solid ${isDark ? '#1F2937' : '#e8eef5'}`,
                          borderRadius: '16px', padding: '14px',
                        }}>
                          <span style={{ color: textMuted, fontSize: '12px', display: 'block', marginBottom: '8px' }}>{b.label}</span>
                          <strong style={{ fontSize: '20px', display: 'block' }}>{b.value}</strong>
                        </div>
                      ))}
                    </div>

                    {s.note && (
                      <div style={{
                        marginTop: '14px', padding: '14px', borderRadius: '16px',
                        background: isDark ? '#0B0E14' : '#f8fafc',
                        border: `1px solid ${isDark ? '#1F2937' : '#e8eef5'}`,
                        fontSize: '13px', lineHeight: '1.55',
                        color: isDark ? '#8B95A5' : '#334155',
                      }}>{s.note}</div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* AI VISUAL ASSISTANT + WATCHLIST */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>AI Visual Assistant</h2>
              <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 18px 0' }}>Screen-share analysis with live chart reading and simple AI chat.</p>

              <div className="dash-visual-grid" style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.8fr', gap: '18px' }}>
                {/* Assistant screen */}
                <div style={{
                  minHeight: '360px', borderRadius: '24px', position: 'relative', overflow: 'hidden',
                  background: isDark ? '#0d1117' : 'linear-gradient(180deg, #f8fbff 0%, #ffffff 100%)',
                  border: `1px solid ${borderColor}`,
                }}>
                  <div style={{ position: 'absolute', left: '16px', top: '16px', right: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 2 }}>
                    <span style={{
                      background: isDark ? 'rgba(34,197,94,0.1)' : '#ecfdf5',
                      border: `1px solid ${isDark ? 'rgba(34,197,94,0.2)' : '#d1fae5'}`,
                      color: green, fontWeight: 800, fontSize: '12px', padding: '8px 12px', borderRadius: '999px',
                    }}>Screen Share Active</span>
                    <span style={{
                      border: `1px solid ${borderColor}`, borderRadius: '999px',
                      padding: '8px 12px', fontSize: '13px', fontWeight: 700,
                      background: isDark ? '#0d1117' : '#fff',
                    }}>TATA MOTORS • 5m</span>
                  </div>

                  <svg viewBox="0 0 1000 380" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1 }}>
                    <defs>
                      <linearGradient id="visArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={green} stopOpacity="0.26" />
                        <stop offset="100%" stopColor={green} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d="M0 280 C90 260,140 300,210 250 C260 215,320 220,380 180 C450 135,520 165,580 145 C640 120,700 110,760 85 C840 60,900 110,1000 55 L1000 380 L0 380 Z" fill="url(#visArea)" />
                    <path d="M0 280 C90 260,140 300,210 250 C260 215,320 220,380 180 C450 135,520 165,580 145 C640 120,700 110,760 85 C840 60,900 110,1000 55" fill="none" stroke={green} strokeWidth="5" strokeLinecap="round" />
                  </svg>

                  <div style={{
                    position: 'absolute', right: '16px', top: '64px', width: '280px',
                    background: isDark ? '#0B0F1A' : '#fff',
                    border: `1px solid ${borderColor}`,
                    boxShadow: '0 10px 28px rgba(15,23,42,.08)',
                    borderRadius: '20px', padding: '16px', zIndex: 2,
                  }}>
                    {[
                      { text: 'Trend bullish?', isUser: true },
                      { text: 'Yes. Breakout confirmed with strong volume.', isUser: false },
                      { text: 'Buy near support, keep SL below 842.', isUser: false },
                    ].map((b, i) => (
                      <div key={i} style={{
                        padding: '12px 14px', borderRadius: '16px', marginBottom: '10px',
                        fontSize: '13px', lineHeight: '1.5',
                        background: b.isUser ? (isDark ? 'rgba(37,99,235,0.1)' : '#eff6ff') : (isDark ? 'rgba(34,197,94,0.1)' : '#f0fdf4'),
                        border: `1px solid ${b.isUser ? (isDark ? 'rgba(37,99,235,0.2)' : '#dbeafe') : (isDark ? 'rgba(34,197,94,0.2)' : '#dcfce7')}`,
                      }}>{b.text}</div>
                    ))}
                  </div>
                </div>

                {/* Watchlist */}
                <div style={{ ...cardStyle, padding: '18px' }}>
                  <h2 style={{ fontSize: '20px', margin: '0 0 6px 0' }}>Watchlist</h2>
                  <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 12px 0' }}>Alerts and quick tracking.</p>
                  {watchlistData.map(w => (
                    <div key={w.symbol} style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '14px 0', borderBottom: `1px solid ${borderColor}`,
                    }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px' }}>{w.symbol}</div>
                        <div style={{ color: textMuted, fontSize: '12px', marginTop: '4px' }}>{w.meta}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <strong style={{ fontSize: '14px' }}>{w.price ?? '—'}</strong>
                        {w.change && (
                          <span style={{ display: 'block', marginTop: '4px', color: w.up ? green : red, fontSize: '12px', fontWeight: 700 }}>{w.change}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* MARKET MOVERS — gainers/losers with day-range ring */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <MarketAction />
            </section>

            {/* INTRADAY WATCH — computed activity ranking */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <IntradayPicks />
            </section>

            {/* PERFORMANCE — real stats from chat-logged trades */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>Performance</h2>
              <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 18px 0' }}>Win rate and P&amp;L from your logged trades.</p>
              {tradeStats && tradeStats.closedCount === 0 && tradeStats.openCount === 0 && (
                <p style={{ color: textMuted, fontSize: '13px', margin: '0 0 14px 0' }}>
                  No trades logged yet — tell the AI chat &quot;I bought X at Y&quot; to start tracking.
                </p>
              )}
              <div className="dash-perf-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
                {[
                  {
                    label: 'Win Rate',
                    value: tradeStats?.winRatePct != null ? `${tradeStats.winRatePct}%` : '—',
                    sub:   tradeStats && tradeStats.closedCount > 0
                             ? `${tradeStats.wins}/${tradeStats.closedCount} profitable`
                             : 'no closed trades yet',
                    color: green,
                  },
                  {
                    label: 'Total P&L',
                    value: tradeStats && tradeStats.closedCount > 0 ? `₹${fmt(tradeStats.totalPnl)}` : '—',
                    sub:   tradeStats && tradeStats.closedCount > 0
                             ? `across ${tradeStats.closedCount} closed trades`
                             : 'no closed trades yet',
                    color: tradeStats && tradeStats.totalPnl < 0 ? red : green,
                  },
                  {
                    label: 'Open Positions',
                    value: tradeStats != null ? String(tradeStats.openCount) : '—',
                    sub:   'tracked via chat',
                    color: green,
                  },
                ].map(s => (
                  <div key={s.label} style={{
                    padding: '22px', borderRadius: '24px', textAlign: 'center',
                    background: isDark ? '#0d1117' : '#fff',
                    border: `1px solid ${borderColor}`,
                  }}>
                    <p style={{ color: textMuted, fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 10px 0' }}>{s.label}</p>
                    <div style={{ fontSize: '46px', marginBottom: '8px', letterSpacing: '-0.04em', color: s.color, lineHeight: 1, fontWeight: 800 }}>{s.value}</div>
                    <span style={{ fontSize: '13px', color: isDark ? '#8B95A5' : '#475569' }}>{s.sub}</span>
                  </div>
                ))}
              </div>
            </section>

          </div>

          {/* ── RIGHT STACK ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

            {/* MARKET SENTIMENT — Donut chart */}
            <section style={{ ...cardStyle, padding: '20px' }}>
              <MarketSentimentDonut isDark={isDark} />
            </section>

            {/* QUICK INDICES — live */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>Quick Indices</h2>
              <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 12px 0' }}>Rolling index view for live market context.</p>
              {quickIndices.map(idx => (
                <div key={idx.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: `1px solid ${borderColor}`, fontSize: '14px' }}>
                  <span>{idx.name}</span>
                  <strong style={{ color: idx.value === '—' ? textMuted : (idx.up ? green : red) }}>{idx.value}</strong>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', fontSize: '14px' }}>
                <span>USD/INR {fxStale && <span style={{ fontSize: '11px', color: textMuted }}>(delayed)</span>}</span>
                <strong style={{ color: textMuted }}>{fx['USD/INR'] != null ? fmt(fx['USD/INR']?.value ?? fx['USD/INR']) : '—'}</strong>
              </div>
            </section>

            {/* ALERTS — market-moving news + high-impact events */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>Alerts</h2>
              <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 12px 0' }}>Economy, policy, and upcoming high-impact events.</p>
              {marketAlerts == null ? (
                <p style={{ color: textMuted, fontSize: '13px' }}>Loading alerts…</p>
              ) : alertItems.length > 0 ? alertItems.map((a, i) => (
                <div key={i} style={{
                  padding: '14px', borderRadius: '16px', marginBottom: '10px',
                  fontSize: '13px', lineHeight: '1.5',
                  background: a.kind === 'event'
                    ? (isDark ? 'rgba(37,99,235,0.08)'  : '#eff6ff')
                    : (isDark ? 'rgba(245,158,11,0.08)' : '#fffbeb'),
                  border: `1px solid ${
                    a.kind === 'event'
                      ? (isDark ? 'rgba(37,99,235,0.2)'  : '#dbeafe')
                      : (isDark ? 'rgba(245,158,11,0.2)' : '#fef3c7')
                  }`,
                }}>{a.text}</div>
              )) : (
                <p style={{ color: textMuted, fontSize: '13px' }}>No market-moving alerts right now.</p>
              )}
            </section>

            {/* NEWS — fear-greed articles */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>News</h2>
              <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 12px 0' }}>Recent headlines driving sentiment.</p>
              {newsItems.length > 0 ? newsItems.map((n, i) => (
                <div key={i} style={{
                  padding: '14px', borderRadius: '16px', marginBottom: '10px',
                  fontSize: '13px', lineHeight: '1.5',
                  background: n.good ? (isDark ? 'rgba(34,197,94,0.05)' : '#f0fdf4') : (isDark ? 'rgba(239,68,68,0.05)' : '#fef2f2'),
                  border: `1px solid ${n.good ? (isDark ? 'rgba(34,197,94,0.15)' : '#dcfce7') : (isDark ? 'rgba(239,68,68,0.15)' : '#fee2e2')}`,
                }}>{n.text}</div>
              )) : (
                <p style={{ color: textMuted, fontSize: '13px' }}>Loading headlines…</p>
              )}
            </section>

            {/* SECTOR PULSE — real per-sector breadth */}
            <section style={{ ...cardStyle, padding: '24px' }}>
              <SectorPulse />
            </section>

          </div>
        </div>

      </div>

      {/* ── FOOTER ── */}
      <Footer />
    </div>
  );
}
