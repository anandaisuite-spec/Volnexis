'use client';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useMarketData } from '@/context/MarketDataContext';
import {
  Zap, BarChart3, Bot, TrendingUp, Shield,
  LogIn, Monitor, Share2, Brain, Bell, Check, ArrowRight,
  Globe, Link2, MessageCircle, Mail, RefreshCw, ChevronDown,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';

/* ─── FIXED ACCENT COLORS (never theme-swapped) ─── */
const BLUE_BTN   = '#277EFF';          // blue buttons stay blue always
const BLUE_GLOW  = '0px 0px 20px rgba(39,126,255,0.40)';
const GREEN      = '#10B981';
const RED        = '#EF4444';

/* ─── SCROLL REVEAL HOOK ─── */
function useReveal() {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setVisible(true); obs.disconnect(); }
    }, { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, visible];
}

function Reveal({ children, delay = 0, style = {} }) {
  const [ref, visible] = useReveal();
  return (
    <div ref={ref} style={{
      transition: `opacity 0.65s ease ${delay}ms, transform 0.65s ease ${delay}ms`,
      opacity: visible ? 1 : 0,
      transform: visible ? 'translateY(0)' : 'translateY(24px)',
      ...style
    }}>{children}</div>
  );
}

/* ─── BADGE ─── */
function Badge({ text }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', background: 'var(--accent-blue-bg)', border: '1px solid var(--accent-blue-border)', borderRadius: 9999, padding: '4px 12px', marginBottom: 16 }}>
      <span style={{ color: 'var(--accent-blue)', fontSize: 12, fontWeight: 600, letterSpacing: '1.2px', textTransform: 'uppercase' }}>{text}</span>
    </div>
  );
}

/* ═══════════════════════════════════════════
   LANDING TICKER
═══════════════════════════════════════════ */
const TICKER_SYMBOLS = [
  { key: 'NIFTY 50',         label: 'NIFTY 50',         source: 'indices' },
  { key: 'SENSEX',            label: 'SENSEX',            source: 'indices' },
  { key: 'NIFTY BANK',        label: 'NIFTY BANK',        source: 'indices' },
  { key: 'NIFTY FIN SERVICE', label: 'NIFTY FIN SERVICE', source: 'indices' },
  { key: 'MIDCAP 100',        label: 'MIDCAP 100',        source: 'indices' },
  { key: 'INDIA VIX',         label: 'INDIA VIX',         source: 'indices' },
  { key: 'USD/INR',           label: 'USD/INR',           source: 'fx'      },
];

function LandingTicker() {
  const { theme } = useTheme();
  const { indices, fx, connected, feedState } = useMarketData();
  const isDark = theme === 'dark';
  const green = isDark ? '#22c55e' : '#16a34a';
  const red   = '#ef4444';

  const items = TICKER_SYMBOLS.map(({ key, label, source }) => {
    const raw       = source === 'fx' ? fx?.[key] : indices?.[key];
    const ltp       = source === 'fx' ? raw?.value : raw?.ltp;
    const changePct = source === 'fx' ? (raw?.changePct ?? null) : (raw?.changePct ?? null);
    const isUp      = (changePct ?? 0) >= 0;
    return { label, ltp, changePct, isUp };
  });

  return (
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
      {/* liquid blob glows */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-40px', left: '15%', width: '200px', height: '120px', borderRadius: '50%', background: isDark ? 'rgba(39,126,255,0.12)' : 'rgba(39,126,255,0.08)', filter: 'blur(32px)' }} />
        <div style={{ position: 'absolute', top: '-30px', left: '50%',  width: '180px', height: '100px', borderRadius: '50%', background: isDark ? 'rgba(34,197,94,0.10)'  : 'rgba(22,163,74,0.07)',  filter: 'blur(28px)' }} />
        <div style={{ position: 'absolute', top: '-40px', right: '12%', width: '160px', height: '110px', borderRadius: '50%', background: isDark ? 'rgba(139,92,246,0.10)' : 'rgba(99,102,241,0.06)', filter: 'blur(30px)' }} />
      </div>

      {/* Live / connecting status */}
      <span style={{
        position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)',
        color: feedState === 'offline' ? '#ef4444' : (connected && feedState === 'live') ? '#22c55e' : '#94a3b8',
        fontSize: '11px', fontWeight: 700, zIndex: 2, whiteSpace: 'nowrap',
      }}>
        {feedState === 'offline' ? '● Feed offline' : connected && feedState === 'live' ? '● Live' : '● Connecting…'}
      </span>

      <div style={{
        display: 'flex',
        width: 'max-content',
        gap: '10px',
        animation: 'ticker-scroll 28s linear infinite',
        position: 'relative', zIndex: 1,
        paddingLeft: '80px',
      }}>
        {[...items, ...items].map((item, i) => (
          <div key={i} style={{
            display: 'flex', alignItems: 'center', gap: '9px',
            minWidth: '168px', padding: '7px 12px',
            borderRadius: '999px',
            border: `1px solid ${isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.85)'}`,
            background: isDark
              ? 'linear-gradient(135deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.03) 100%)'
              : 'linear-gradient(135deg, rgba(255,255,255,0.85) 0%, rgba(240,245,255,0.70) 100%)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            boxShadow: isDark
              ? 'inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 8px rgba(0,0,0,0.25)'
              : 'inset 0 1px 0 rgba(255,255,255,1), 0 2px 8px rgba(15,23,42,0.06)',
            flexShrink: 0,
          }}>
            <div style={{
              width: '7px', height: '7px', borderRadius: '50%',
              background: item.isUp ? green : red,
              boxShadow: `0 0 0 3px ${item.isUp ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)'}, 0 0 8px ${item.isUp ? 'rgba(34,197,94,0.4)' : 'rgba(239,68,68,0.4)'}`,
              flexShrink: 0,
            }} />
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 700, marginBottom: '1px', letterSpacing: '0.04em', color: isDark ? 'rgba(255,255,255,0.6)' : 'rgba(15,23,42,0.55)' }}>{item.label}</div>
              <div style={{ fontSize: '11.5px', fontWeight: 800, color: item.isUp ? green : red }}>
                {item.ltp != null
                  ? Number(item.ltp).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                  : '—'}
                {item.changePct != null && (
                  <span style={{ fontWeight: 600, fontSize: '10.5px', marginLeft: '4px' }}>
                    {item.isUp ? '▲' : '▼'}{Math.abs(item.changePct).toFixed(2)}%
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════
   HERO
═══════════════════════════════════════════ */
function Hero() {
  const { theme } = useTheme();
  const isLight = theme === 'light';

  return (
    <section style={{ minHeight: '100vh', background: 'var(--bg-primary)', position: 'relative', overflow: 'hidden', paddingTop: 80 }}>

      {/* Full-bleed background image */}
      <img
        src={isLight ? '/hero-bg-light.png.png' : '/hero-bg.png.png'}
        alt=""
        style={{
          position: 'absolute', inset: 0,
          width: '100%', height: '100%',
          objectFit: 'cover',
          objectPosition: '65% center',
          display: 'block',
        }}
      />


      {/* Hero content — top-left aligned */}
      <div style={{
        position: 'relative', zIndex: 1,
        width: '100%', minHeight: '100vh',
        display: 'flex', alignItems: 'flex-start',
        paddingTop: 160, paddingBottom: 80,
        paddingLeft: 64, paddingRight: 64,
      }}>
        <div style={{ maxWidth: 700 }}>

          {/* Badge */}
          <div style={{
            display: 'inline-flex', alignItems: 'center',
            background: isLight ? 'rgba(248,250,252,0.85)' : 'rgba(19,24,35,0.85)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 9999, padding: '5px 14px', marginBottom: 28,
          }}>
            <span style={{ color: 'var(--accent-blue)', fontSize: 11, fontWeight: 600, letterSpacing: '1.4px', textTransform: 'uppercase' }}>AI Powered Trading</span>
          </div>

          {/* H1 */}
          <h1 style={{
            fontFamily: 'Space Grotesk, sans-serif',
            fontSize: 64,
            fontWeight: 800, lineHeight: 1.08,
            color: isLight ? '#0F172A' : '#fff', margin: '0 0 28px',
            letterSpacing: '-0.03em',
            whiteSpace: 'pre-line',
          }}>
            {'Simple AI Insights for\n'}
            <span style={{ color: 'var(--accent-blue)' }}>{'Smarter Trading\n'}</span>
            {'Decisions'}
          </h1>

          {/* Subtitle */}
          <p style={{
            fontSize: 16, color: isLight ? '#475569' : '#8B95A5',
            lineHeight: '28px', maxWidth: 460,
            margin: '0 0 40px',
          }}>
            Advanced AI tools that analyze the market, generate<br />
            signals and help you trade with confidence.
          </p>

          {/* CTA */}
          <a href="#pricing" style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            background: BLUE_BTN, color: '#fff', padding: '15px 34px',
            borderRadius: 9999, fontSize: 16, fontWeight: 600,
            textDecoration: 'none', boxShadow: BLUE_GLOW,
            transition: 'opacity 0.2s, transform 0.2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.opacity = '0.88'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
            onMouseLeave={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'translateY(0)'; }}>
            Start Trading Now <ArrowRight size={18} />
          </a>

        </div>
      </div>

      {/* Ticker pinned just below navbar */}
      <div style={{ position: 'absolute', top: 80, left: 0, right: 0, zIndex: 2 }}>
        <LandingTicker />
      </div>
    </section>
  );
}


/* ═══════════════════════════════════════════
   FEATURES
═══════════════════════════════════════════ */
function Features() {
  const cards = [
    { icon: <BarChart3 size={24} color="#2B7FFF" />, iconBg: 'rgba(43,127,255,0.10)', title: 'Real-Time Signals', desc: 'It scans the market 24/7 and delivers high-probability trading signals instantly.' },
    { icon: <Bot size={24} color="#00C950" />, iconBg: 'rgba(0,201,80,0.10)', title: 'AI Trading Assistant', desc: 'Ask anything about the market. Get smart answers, ideas, and trade suggestions.' },
    { icon: <TrendingUp size={24} color="#AD46FF" />, iconBg: 'rgba(173,70,255,0.10)', title: 'AI Market Analysis', desc: 'In-depth analysis of trends, patterns, and sentiment to help you stay ahead.' },
    { icon: <Shield size={24} color="#EFB100" />, iconBg: 'rgba(240,177,0,0.10)', title: 'Risk Detection', desc: 'It identifies potential risks and stop-loss opportunities before they happen.' },
  ];
  return (
    <section id="features" style={{ background: 'var(--bg-secondary)', padding: '96px 80px' }}>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <Reveal>
          <div style={{ textAlign: 'center', marginBottom: 64 }}>
            <Badge text="AI Powered Features" />
            <h2 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 'clamp(26px, 3.5vw, 36px)', fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Everything You Need to Trade Smarter</h2>
            <p style={{ fontSize: 18, color: 'var(--text-muted)', maxWidth: 480, margin: '0 auto' }}>Powerful AI tools designed to give you an edge in the market.</p>
          </div>
        </Reveal>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24 }}>
          {cards.map((c, i) => (
            <Reveal key={c.title} delay={i * 80}>
              <div style={{
                background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: 24,
                padding: 32, display: 'flex', flexDirection: 'column', gap: 16, minHeight: 280,
                transition: 'border-color 0.25s, transform 0.25s, box-shadow 0.25s',
              }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(39,126,255,0.35)'; e.currentTarget.style.transform = 'translateY(-4px)'; e.currentTarget.style.boxShadow = '0 8px 32px rgba(39,126,255,0.12)'; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-primary)'; e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none'; }}>
                <div style={{ width: 48, height: 48, borderRadius: 12, background: c.iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{c.icon}</div>
                <div>
                  <h3 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 20, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 8 }}>{c.title}</h3>
                  <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: '23px', margin: 0 }}>{c.desc}</p>
                </div>
                <a href="#" style={{ color: 'var(--accent-blue)', fontSize: 14, fontWeight: 500, textDecoration: 'none', marginTop: 'auto' }}>Learn more →</a>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   DASHBOARD PREVIEW
═══════════════════════════════════════════ */
function DashboardPreview() {
  const stocks = [
    { t: 'RELIANCE', p: '₹2,945', c: '+1.38%', up: true },
    { t: 'TCS', p: '₹3,661', c: '-1.35%', up: false },
    { t: 'ICICIBANK', p: '₹1,245', c: '+2.15%', up: true },
    { t: 'SBIN', p: '₹812', c: '-0.54%', up: false },
    { t: 'INFY', p: '₹1,692', c: '+0.67%', up: true },
  ];

  return (
    <section style={{ background: 'var(--bg-tertiary)', padding: '96px 120px' }}>
      <div style={{ maxWidth: 1280, margin: '0 auto', display: 'flex', gap: 64, alignItems: 'center', flexWrap: 'wrap' }}>
        {/* Left */}
        <Reveal style={{ flex: '0 0 320px' }}>
          <div style={{ maxWidth: 336 }}>
            <Badge text="Powerful Dashboard" />
            <h2 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 'clamp(26px, 3vw, 36px)', fontWeight: 700, color: 'var(--text-primary)', lineHeight: '45px', marginBottom: 16 }}>
              All Your Trading Insights in <span style={{ color: 'var(--accent-blue)' }}>One Place</span>
            </h2>
            <p style={{ fontSize: 18, color: 'var(--text-muted)', lineHeight: '29px', marginBottom: 28 }}>
              Track the market, analyze trends, and execute trades — all from a single, clean dashboard.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 32 }}>
              {['Live market data & charts', 'AI generated signals', 'Portfolio & performance tracking', 'News & sentiment updates'].map(f => (
                <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 20, height: 20, borderRadius: '50%', background: 'var(--accent-blue-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Check size={12} color={BLUE_BTN} />
                  </div>
                  <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-primary)' }}>{f}</span>
                </div>
              ))}
            </div>
            <a href="/dashboard" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: BLUE_BTN, color: '#fff', padding: '12px 24px', borderRadius: 9999, fontSize: 14, fontWeight: 500, textDecoration: 'none', boxShadow: BLUE_GLOW }}>
              Explore Dashboard <ArrowRight size={16} />
            </a>
          </div>
        </Reveal>

        {/* Right: Mock dashboard */}
        <Reveal delay={120} style={{ flex: 1, minWidth: 0 }}>
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: 24, overflow: 'hidden', boxShadow: '0 32px 80px rgba(0,0,0,0.15)' }}>
            {/* Top bar */}
            <div style={{ background: 'var(--dashboard-top)', borderBottom: '1px solid var(--border-primary)', height: 49, padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <BarChart3 size={16} color={BLUE_BTN} />
                <span style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: 15 }}>NIFTY 50</span>
                <span style={{ color: GREEN, fontSize: 13 }}>+1.42%</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <RefreshCw size={15} color="var(--text-secondary)" />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div style={{ width: 24, height: 24, borderRadius: '50%', background: `linear-gradient(135deg, ${BLUE_BTN}, #00C6FF)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#fff' }}>A</div>
                  <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Alex Trader</span>
                  <ChevronDown size={13} color="var(--text-secondary)" />
                </div>
              </div>
            </div>

            <div style={{ display: 'flex' }}>
              {/* Sidebar */}
              <div style={{ width: 140, background: 'var(--dashboard-top)', borderRight: '1px solid var(--border-primary)', padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {[{ label: 'Overview', active: true }, { label: 'Signals' }, { label: 'Analysis' }, { label: 'News' }, { label: 'Portfolio' }, { label: 'Settings' }].map(item => (
                  <div key={item.label} style={{ padding: '8px 12px', borderRadius: 12, background: item.active ? 'var(--accent-blue-bg)' : 'transparent', color: item.active ? 'var(--accent-blue)' : 'var(--text-secondary)', fontSize: 13, fontWeight: item.active ? 600 : 400, cursor: 'pointer' }}>{item.label}</div>
                ))}
              </div>

              {/* Main */}
              <div style={{ flex: 1, padding: 16, minWidth: 0 }}>
                {/* Stats */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 14 }}>
                  {[
                    { label: 'Total Balance', val: '₹24,850', sub: '+₹45 today', color: GREEN },
                    { label: "Today's P&L", val: '+₹1,250', sub: '+5.3%', color: GREEN },
                    { label: 'Win Rate', val: '68.4%', sub: '↑ 2.1%', color: BLUE_BTN },
                    { label: 'Active Signals', val: '12', sub: '3 new', color: '#F59E0B' },
                  ].map(s => (
                    <div key={s.label} style={{ background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 12, padding: '10px 12px' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginBottom: 4 }}>{s.label}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: s.color }}>{s.val}</div>
                      <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{s.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Chart */}
                <div style={{ background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 14, padding: 14, marginBottom: 14 }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                    {['1D', '1W', '1M', '3M', '1Y'].map((t, i) => (
                      <span key={t} style={{ fontSize: 12, padding: '3px 10px', borderRadius: 6, background: i === 0 ? BLUE_BTN : 'transparent', color: i === 0 ? '#fff' : 'var(--text-secondary)', cursor: 'pointer' }}>{t}</span>
                    ))}
                  </div>
                  <svg viewBox="0 0 400 100" style={{ width: '100%', height: 80 }}>
                    <defs>
                      <linearGradient id="chartGrad" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor={BLUE_BTN} stopOpacity="0.3" />
                        <stop offset="100%" stopColor={BLUE_BTN} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d="M0,80 L40,65 L80,70 L120,50 L160,55 L200,35 L240,40 L280,25 L320,30 L360,15 L400,20 L400,100 L0,100 Z" fill="url(#chartGrad)" />
                    <path d="M0,80 L40,65 L80,70 L120,50 L160,55 L200,35 L240,40 L280,25 L320,30 L360,15 L400,20" fill="none" stroke={BLUE_BTN} strokeWidth="2" />
                    {[0,40,80,120,160,200,240,280,320,360].map((x, i) => {
                      const y = [80,65,70,50,55,35,40,25,30,15][i];
                      const up = i % 3 !== 1;
                      return <rect key={x} x={x+16} y={up ? y-6 : y} width="8" height="6" fill={up ? GREEN : RED} opacity="0.7" rx="1" />;
                    })}
                  </svg>
                </div>

                {/* Portfolio mini */}
                <div style={{ display: 'flex', gap: 10 }}>
                  <div style={{ flex: 1, background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 14, padding: 12 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 8, fontWeight: 600 }}>PORTFOLIO</div>
                    {stocks.slice(0, 4).map(s => (
                      <div key={s.t} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border-primary)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div style={{ width: 6, height: 6, borderRadius: '50%', background: s.up ? GREEN : RED }} />
                          <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 500 }}>{s.t}</span>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 11, color: 'var(--text-primary)' }}>{s.p}</div>
                          <div style={{ fontSize: 10, color: s.up ? GREEN : RED }}>{s.c}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ width: 120, background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 8, fontWeight: 600 }}>SENTIMENT</div>
                    <svg viewBox="0 0 80 50" style={{ width: 80 }}>
                      <path d="M10,40 A30,30 0 0,1 70,40" fill="none" stroke="var(--border-primary)" strokeWidth="8" strokeLinecap="round" />
                      <path d="M10,40 A30,30 0 0,1 62,22" fill="none" stroke={GREEN} strokeWidth="8" strokeLinecap="round" />
                      <text x="40" y="38" textAnchor="middle" fill="var(--text-primary)" fontSize="14" fontWeight="700">72</text>
                    </svg>
                    <div style={{ fontSize: 11, color: GREEN, fontWeight: 600 }}>Greed</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   BUILT FOR EVERY TRADER
═══════════════════════════════════════════ */
function BuiltForEveryTrader() {
  const beginnerFeatures = [
    'Easy Buy & Sell Signals',
    'Smart Stop Loss Suggestion',
    'AI Confidence Score',
    'Beginner Friendly Dashboard',
    'Simple Market Explanation',
    'One-Click AI Insights',
  ];
  const advancedFeatures = [
    'Easy Buy & Sell Signals',
    'Smart Stop Loss Suggestion',
    'AI Confidence Score',
    'EMA / RSI / MACD Analysis',
    'VWAP & Volume Tracking',
    'Institutional Buying Overview',
  ];
  const analysisRows = [
    { label: 'EMA20 > EMA50',    value: 'Bullish',           color: '#00C853' },
    { label: 'RSI Momentum',     value: '64',                color: BLUE_BTN },
    { label: 'MACD Signal',      value: 'Bullish Crossover', color: '#00C853' },
    { label: 'VWAP Support',     value: 'Above',             color: '#00C853' },
    { label: 'Volume Activity',  value: 'High Buying',       color: '#F59E0B' },
    { label: 'Market Structure', value: 'Breakout',          color: BLUE_BTN },
  ];

  return (
    <section style={{ background: 'var(--bg-secondary)', padding: '96px 40px', position: 'relative', overflow: 'hidden' }}>
      {/* Ambient glows */}
      <div style={{ position: 'absolute', left: '20%', top: '10%', width: 400, height: 400, borderRadius: '50%', background: 'var(--accent-blue-bg)', filter: 'blur(90px)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', right: '15%', bottom: '10%', width: 350, height: 350, borderRadius: '50%', background: 'rgba(0,200,83,0.04)', filter: 'blur(90px)', pointerEvents: 'none' }} />

      <div style={{ maxWidth: 1100, margin: '0 auto' }}>

        {/* Header */}
        <Reveal>
          <div style={{ textAlign: 'center', marginBottom: 64 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: 'var(--accent-blue-bg)', border: '1px solid var(--accent-blue-border)', borderRadius: 9999, padding: '5px 16px', marginBottom: 18 }}>
              <Zap size={13} color={BLUE_BTN} fill={BLUE_BTN} />
              <span style={{ color: 'var(--accent-blue)', fontSize: 12, fontWeight: 600, letterSpacing: '1.2px', textTransform: 'uppercase' }}>AI Trading Experience</span>
            </div>
            <h2 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 'clamp(30px, 4.5vw, 54px)', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.1, marginBottom: 16 }}>
              Built For <span style={{ color: 'var(--accent-blue)' }}>Every</span> Trader
            </h2>
            <p style={{ fontSize: 17, color: 'var(--text-secondary)', maxWidth: 560, margin: '0 auto', lineHeight: 1.7 }}>
              Beginner-friendly simplicity for new traders and advanced AI-powered market analysis for professional trading decisions.
            </p>
          </div>
        </Reveal>

        {/* Two cards */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, alignItems: 'stretch' }}>

          {/* ── Beginner Card ── */}
          <Reveal delay={60} style={{ height: '100%' }}>
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: 24, padding: 28, position: 'relative', overflow: 'hidden', height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
              <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: 'linear-gradient(90deg, transparent, #00C853, transparent)' }} />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                <div style={{ background: 'rgba(0,200,83,0.12)', border: '1px solid rgba(0,200,83,0.25)', borderRadius: 9999, padding: '4px 12px' }}>
                  <span style={{ color: '#00C853', fontSize: 12, fontWeight: 600 }}>Beginner Mode</span>
                </div>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(245,158,11,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24 }}>⭐</div>
              </div>

              <h3 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>Simple AI Trading</h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.65, marginBottom: 22 }}>
                Zero-confusion AI trading insights designed for new-to-intermediate traders. Easy to use, simple, and beginner-friendly analysis.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
                {beginnerFeatures.map(f => (
                  <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 20, height: 20, borderRadius: 5, background: 'rgba(0,200,83,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Check size={12} color="#00C853" />
                    </div>
                    <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{f}</span>
                  </div>
                ))}
              </div>

              {/* Signal card */}
              <div style={{ background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 16, padding: 18, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <span style={{ color: '#00C853', fontWeight: 700, fontSize: 15 }}>BUY • Tata Motors</span>
                  <span style={{ color: BLUE_BTN, fontWeight: 700, fontSize: 16 }}>72%</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
                  {[
                    { label: 'Entry',     value: '₹850' },
                    { label: 'Target',    value: '₹870' },
                    { label: 'Stop Loss', value: '₹842' },
                    { label: 'Risk',      value: 'Medium', bold: true },
                  ].map(item => (
                    <div key={item.label} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: 10, padding: '10px 14px' }}>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>{item.label}</div>
                      <div style={{ fontSize: 17, fontWeight: item.bold ? 700 : 600, color: 'var(--text-primary)' }}>{item.value}</div>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 14px', background: 'rgba(0,200,83,0.06)', border: '1px solid rgba(0,200,83,0.15)', borderRadius: 10 }}>
                  <div style={{ width: 18, height: 18, borderRadius: '50%', border: '1.5px solid #00C853', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1 }}>
                    <Check size={10} color="#00C853" />
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>Strong bullish momentum with institutional buying activity.</span>
                </div>
              </div>
            </div>
          </Reveal>

          {/* ── Advanced Card ── */}
          <Reveal delay={130} style={{ height: '100%' }}>
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: 24, padding: 28, position: 'relative', overflow: 'hidden', height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
              <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: `linear-gradient(90deg, transparent, ${BLUE_BTN}, transparent)` }} />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                <div style={{ background: 'var(--accent-blue-bg)', border: '1px solid var(--accent-blue-border)', borderRadius: 9999, padding: '4px 12px' }}>
                  <span style={{ color: 'var(--accent-blue)', fontSize: 12, fontWeight: 600 }}>Advanced Mode</span>
                </div>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--accent-blue-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <BarChart3 size={22} color={BLUE_BTN} />
                </div>
              </div>

              <h3 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>Professional AI Analysis</h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.65, marginBottom: 22 }}>
                Deep technical analysis with AI-powered screening, strategy analysis, and institutional insights for advanced traders.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
                {advancedFeatures.map(f => (
                  <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 20, height: 20, borderRadius: 5, background: 'var(--accent-blue-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Check size={12} color={BLUE_BTN} />
                    </div>
                    <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{f}</span>
                  </div>
                ))}
              </div>

              {/* Analysis rows */}
              <div style={{ background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 16, padding: '4px 0', marginBottom: 16, flex: 1 }}>
                {analysisRows.map((row, i) => (
                  <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 18px', borderBottom: i < analysisRows.length - 1 ? '1px solid var(--border-primary)' : 'none' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{row.label}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: row.color }}>{row.value}</span>
                  </div>
                ))}
              </div>

              {/* Summary box */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 16px', background: 'var(--accent-blue-bg)', border: '1px solid var(--accent-blue-border)', borderRadius: 12 }}>
                <div style={{ width: 20, height: 20, borderRadius: '50%', border: `1.5px solid ${BLUE_BTN}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1 }}>
                  <Check size={11} color={BLUE_BTN} />
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  Strong bullish structure confirmed with EMA alignment, MACD crossover, rising RSI momentum, and institutional buying activity above VWAP support levels.
                </span>
              </div>
            </div>
          </Reveal>

        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   HOW IT WORKS
═══════════════════════════════════════════ */
function HowItWorks() {
  const [pathVisible, setPathVisible] = useState(false);
  const [nodesVisible, setNodesVisible] = useState([false, false, false, false, false]);
  const sectionRef = useRef(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const timers = [];
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setPathVisible(true);
        [0, 1, 2, 3, 4].forEach(i => {
          const t = setTimeout(() => setNodesVisible(prev => {
            const next = [...prev]; next[i] = true; return next;
          }), 400 + i * 220);
          timers.push(t);
        });
      } else {
        timers.forEach(t => clearTimeout(t));
        timers.length = 0;
        setPathVisible(false);
        setNodesVisible([false, false, false, false, false]);
      }
    }, { threshold: 0.2 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const steps = [
    { num: '01', color: BLUE_BTN,   icon: <LogIn  size={22} color={BLUE_BTN}   />, title: 'Login to Volnexis',    desc: 'Open your AI trading dashboard.' },
    { num: '02', color: BLUE_BTN,   icon: <Monitor size={22} color={BLUE_BTN}  />, title: 'Open Your Chart',      desc: 'Connect your preferred platform.' },
    { num: '03', color: '#00E5FF',  icon: <Share2  size={22} color="#00E5FF"   />, title: 'Share Your Screen',    desc: 'AI reads charts, candles, and market movement live.' },
    { num: '04', color: '#00C853',  icon: <Brain   size={22} color="#00C853"   />, title: 'AI Market Analysis',   desc: 'Detects trend, momentum, support, resistance, and breakout zones.' },
    { num: '05', color: '#B2FF59',  icon: <Bell    size={22} color="#B2FF59"   />, title: 'Get AI Trade Signals', desc: 'Receive Buy, Sell, Target, Stop-Loss, and Confidence insights instantly.' },
  ];

  const W = 1000, H = 420;
  const nodes = [
    { cx: 95,  cy: 310 },
    { cx: 272, cy: 248 },
    { cx: 480, cy: 168 },
    { cx: 688, cy: 218 },
    { cx: 890, cy: 118 },
  ];

  const pathD = `M ${nodes[0].cx},${nodes[0].cy}
    C ${nodes[0].cx + 80},${nodes[0].cy} ${nodes[1].cx - 80},${nodes[1].cy} ${nodes[1].cx},${nodes[1].cy}
    C ${nodes[1].cx + 80},${nodes[1].cy} ${nodes[2].cx - 80},${nodes[2].cy} ${nodes[2].cx},${nodes[2].cy}
    C ${nodes[2].cx + 80},${nodes[2].cy} ${nodes[3].cx - 80},${nodes[3].cy} ${nodes[3].cx},${nodes[3].cy}
    C ${nodes[3].cx + 80},${nodes[3].cy} ${nodes[4].cx - 80},${nodes[4].cy} ${nodes[4].cx},${nodes[4].cy}`;

  const labelAbove = [true, false, true, false, true];

  return (
    <section id="how-it-works" ref={sectionRef} style={{
      background: 'radial-gradient(ellipse 80% 50% at 50% 0%, var(--accent-blue-bg) 0%, transparent 70%), var(--bg-steps)',
      padding: '96px 40px 112px',
      position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', left: '8%',  top: '15%',    width: 320, height: 320, borderRadius: '50%', background: 'var(--accent-blue-bg)', filter: 'blur(80px)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', right: '8%', bottom: '10%', width: 280, height: 280, borderRadius: '50%', background: 'rgba(0,200,83,0.05)',    filter: 'blur(80px)', pointerEvents: 'none' }} />

      <div style={{ maxWidth: 1100, margin: '0 auto' }}>

        <Reveal>
          <div style={{ textAlign: 'center', marginBottom: 64 }}>
            <Badge text="How Volnexis Works" />
            <h2 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 'clamp(28px, 3.5vw, 40px)', fontWeight: 700, color: 'var(--text-primary)', margin: '12px 0 14px', letterSpacing: '-0.01em' }}>
              Simple Steps. Powerful Results.
            </h2>
            <p style={{ fontSize: 17, color: 'var(--text-muted)', maxWidth: 420, margin: '0 auto' }}>
              Here&apos;s how Volnexis helps you stay ahead in the market.
            </p>
          </div>
        </Reveal>

        {/* ── Desktop zigzag ── */}
        <div className="steps-desktop" style={{ position: 'relative' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
          >
            <defs>
              <style>{`
                @keyframes drawPath {
                  from { stroke-dashoffset: 2400; }
                  to   { stroke-dashoffset: 0; }
                }
                @keyframes popIn {
                  0%   { transform: scale(0); opacity: 0; }
                  60%  { transform: scale(1.15); opacity: 1; }
                  100% { transform: scale(1); opacity: 1; }
                }
                @keyframes pulseRing {
                  0%   { transform: scale(1);   opacity: 0.6; }
                  100% { transform: scale(1.9); opacity: 0; }
                }
              `}</style>
            </defs>

            <path
              d={pathD}
              fill="none"
              stroke="rgba(0,180,255,0.35)"
              strokeWidth="2"
              strokeDasharray="10 7"
              strokeDashoffset={pathVisible ? 0 : 2400}
              style={{
                transition: pathVisible ? 'stroke-dashoffset 1.8s ease 0.1s' : 'none',
              }}
            />

            {nodes.map((n, i) => {
              const s = steps[i];
              const above = labelAbove[i];
              const vis = nodesVisible[i];
              const LW = 170;
              const lx = n.cx - LW / 2;
              const ly = above ? n.cy - 165 : n.cy + 42;

              return (
                <g key={i}>
                  {vis && (
                    <circle
                      cx={n.cx} cy={n.cy} r={36}
                      fill="none" stroke={s.color} strokeWidth="1.5" opacity="0"
                      style={{ transformOrigin: `${n.cx}px ${n.cy}px`, animation: `pulseRing 2s ease-out ${i * 0.22}s infinite` }}
                    />
                  )}

                  <circle
                    cx={n.cx} cy={n.cy} r={28}
                    fill="var(--bg-steps)"
                    stroke={s.color}
                    strokeWidth="1.8"
                    style={{
                      filter: vis ? `drop-shadow(0 0 8px ${s.color}88)` : 'none',
                      transformOrigin: `${n.cx}px ${n.cy}px`,
                      transform: vis ? 'scale(1)' : 'scale(0)',
                      opacity: vis ? 1 : 0,
                      transition: vis ? `transform 0.45s cubic-bezier(0.34,1.56,0.64,1) ${i*0.05}s, opacity 0.3s ease` : 'none',
                    }}
                  />

                  <foreignObject
                    x={n.cx - 13} y={n.cy - 13} width={26} height={26}
                    style={{
                      transformOrigin: `${n.cx}px ${n.cy}px`,
                      transform: vis ? 'scale(1)' : 'scale(0)',
                      opacity: vis ? 1 : 0,
                      transition: vis ? `transform 0.45s cubic-bezier(0.34,1.56,0.64,1) ${i*0.05+0.05}s, opacity 0.3s ease ${i*0.05+0.05}s` : 'none',
                    }}
                  >
                    <div style={{ width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {s.icon}
                    </div>
                  </foreignObject>

                  <foreignObject
                    x={lx} y={ly} width={LW} height={150}
                    style={{
                      opacity: vis ? 1 : 0,
                      transform: vis ? 'translateY(0)' : above ? 'translateY(-10px)' : 'translateY(10px)',
                      transition: vis ? `opacity 0.5s ease ${i*0.22+0.2}s, transform 0.5s ease ${i*0.22+0.2}s` : 'none',
                    }}
                  >
                    <div style={{ textAlign: 'center', padding: '0 6px' }}>
                      <div style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 17, fontWeight: 800, color: s.color, marginBottom: 6, letterSpacing: '0.02em' }}>{s.num}</div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6, lineHeight: 1.35 }}>{s.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>{s.desc}</div>
                    </div>
                  </foreignObject>
                </g>
              );
            })}
          </svg>
        </div>

        {/* ── Mobile vertical list ── */}
        <div className="steps-mobile">
          {steps.map((s, i) => (
            <Reveal key={s.num} delay={i * 80}>
              <div style={{ display: 'flex', gap: 20, marginBottom: 32 }}>
                <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--bg-steps)', border: `2px solid ${s.color}`, boxShadow: `0 0 12px ${s.color}66`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{s.icon}</div>
                  {i < steps.length - 1 && <div style={{ width: 2, flex: 1, background: 'var(--border-primary)', marginTop: 8 }} />}
                </div>
                <div style={{ paddingTop: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: s.color, marginBottom: 4 }}>{s.num}</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>{s.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{s.desc}</div>
                </div>
              </div>
            </Reveal>
          ))}
        </div>

      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   PRICING
═══════════════════════════════════════════ */
function Pricing() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <section id="pricing" style={{ background: 'var(--bg-steps)', padding: '96px 48px' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', textAlign: 'center' }}>
        <Reveal>
          <Badge text="Pricing" />

          {/* Big emoji / icon */}
          <div style={{ fontSize: 72, margin: '24px 0 20px', lineHeight: 1 }}>🚀</div>

          <h2 style={{
            fontFamily: 'Space Grotesk, sans-serif',
            fontSize: 'clamp(32px, 5vw, 52px)',
            fontWeight: 800, letterSpacing: '-0.03em',
            color: 'var(--text-primary)',
            margin: '0 0 16px',
          }}>Coming Soon</h2>

          <p style={{
            fontSize: 18, color: 'var(--text-muted)',
            maxWidth: 440, margin: '0 auto 0',
            lineHeight: 1.6,
          }}>
            We&apos;re crafting flexible plans for every trader. Stay tuned.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   CTA SECTION — Trade Smarter with AI
═══════════════════════════════════════════ */
function CTASection() {
  const { theme } = useTheme();
  const isLight = theme === 'light';
  return (
    <section style={{ position: 'relative', overflow: 'hidden' }}>
      <img
        src={isLight ? '/CTA-light.png' : '/CTA.png'}
        alt=""
        style={{ width: '100%', height: 'auto', display: 'block' }}
      />

      {/* Dark mode: gradient overlay so text is readable */}
      {!isLight && (
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to bottom, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.45) 35%, transparent 65%)' }} />
      )}

      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, textAlign: 'center', padding: '64px 24px 0' }}>
        <Reveal>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.08)', border: isLight ? '1px solid rgba(0,0,0,0.12)' : '1px solid rgba(255,255,255,0.18)', borderRadius: 9999, padding: '6px 18px', marginBottom: 22 }}>
            <Zap size={13} color={isLight ? '#0F172A' : '#fff'} fill={isLight ? '#0F172A' : '#fff'} />
            <span style={{ color: isLight ? '#0F172A' : '#fff', fontSize: 13, fontWeight: 600, letterSpacing: '0.05em' }}>AI-Powered Trading Platform</span>
          </div>
        </Reveal>
        <Reveal delay={60}>
          <h2 style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 'clamp(36px, 5.5vw, 68px)', fontWeight: 800, lineHeight: 1.08, color: isLight ? '#0F172A' : '#fff', marginBottom: 16, letterSpacing: '-0.02em' }}>
            Trade Smarter <span style={{ color: BLUE_BTN }}>with AI</span>
          </h2>
        </Reveal>
        <Reveal delay={120}>
          <p style={{ fontSize: 18, color: isLight ? '#334155' : 'rgba(255,255,255,0.65)', lineHeight: 1.65, maxWidth: 500, margin: '0 auto 32px' }}>
            Harness the power of artificial intelligence to make informed<br />trading decisions in real-time.
          </p>
        </Reveal>
        <Reveal delay={180}>
          <a href="#pricing" style={{
            display: 'inline-flex', alignItems: 'center', gap: 10,
            background: BLUE_BTN, color: '#fff',
            padding: '16px 44px', borderRadius: 10,
            fontSize: 17, fontWeight: 700, textDecoration: 'none',
            boxShadow: `0 0 36px rgba(39,126,255,0.55), 0 4px 20px rgba(39,126,255,0.3)`,
            transition: 'opacity 0.2s, transform 0.2s',
          }}
            onMouseEnter={e => { e.currentTarget.style.opacity = '0.88'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
            onMouseLeave={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'translateY(0)'; }}>
            Start Trading Now <ArrowRight size={20} />
          </a>
        </Reveal>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   FOOTER
═══════════════════════════════════════════ */
function Footer() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const cols = [
    { heading: 'Product', links: ['Dashboard', 'AI Visual', 'Market News', 'Chat-log'] },
    { heading: 'Company', links: ['About Us', 'Careers', 'Blog', 'Contact'] },
    { heading: 'Support', links: ['Help Center', 'Guides', 'Terms of Service', 'Privacy Policy'] },
  ];
  const socials = [
    { icon: <Globe size={16} />, href: '#' },
    { icon: <Link2 size={16} />, href: '#' },
    { icon: <MessageCircle size={16} />, href: '#' },
    { icon: <Mail size={16} />, href: '#' },
  ];

  return (
    <footer style={{ background: 'var(--bg-secondary)', borderTop: '1px solid var(--border-primary)', padding: '64px 120px 32px' }}>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 2fr', gap: 40, marginBottom: 48, flexWrap: 'wrap' }}>
          {/* Brand */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16 }}>
              <img src={isDark ? '/logo.png.png' : '/logo-light.png'} alt="Volnexis" style={{ height: 48, width: 'auto', display: 'block', ...(isDark ? { mixBlendMode: 'screen' } : {}) }} />
              <img src={isDark ? '/logo-text.png.png' : '/logo-text-light.png'} alt="Volnexis" style={{ height: 24, width: 'auto', display: 'block', ...(isDark ? { mixBlendMode: 'screen' } : {}) }} />
            </div>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: '23px', maxWidth: 205, marginBottom: 20 }}>
              AI-powered trading assistant that helps you make smarter decisions in the market.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              {socials.map((s, i) => (
                <a key={i} href={s.href} style={{ width: 32, height: 32, borderRadius: 9999, background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', color: 'var(--text-muted)', transition: 'background 0.2s, color 0.2s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'var(--accent-blue-bg)'; e.currentTarget.style.color = 'var(--accent-blue)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-card-inner)'; e.currentTarget.style.color = 'var(--text-muted)'; }}>{s.icon}</a>
              ))}
            </div>
          </div>

          {/* Link cols */}
          {cols.map(col => (
            <div key={col.heading}>
              <h4 style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 20 }}>{col.heading}</h4>
              {col.links.map(l => (
                <div key={l} style={{ marginBottom: 12 }}>
                  <a href="#" style={{ fontSize: 14, color: 'var(--text-muted)', textDecoration: 'none', transition: 'color 0.2s' }}
                    onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
                    onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>{l}</a>
                </div>
              ))}
            </div>
          ))}

          {/* Newsletter */}
          <div>
            <h4 style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 12 }}>Newsletter</h4>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: '23px', marginBottom: 16 }}>Stay updated with market insights and product updates.</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="email" placeholder="Enter your email"
                style={{ flex: 1, background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 12, padding: '8px 12px', color: 'var(--text-primary)', fontSize: 14, outline: 'none', minWidth: 0 }}
                onFocus={e => e.currentTarget.style.borderColor = BLUE_BTN}
                onBlur={e => e.currentTarget.style.borderColor = 'var(--border-primary)'}
              />
              <button style={{ width: 40, height: 40, flexShrink: 0, background: BLUE_BTN, border: 'none', borderRadius: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ArrowRight size={16} color="#fff" />
              </button>
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--border-primary)', paddingTop: 32, textAlign: 'center' }}>
          <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>&copy; 2025 Volnexis. All Rights Reserved.</span>
        </div>
      </div>
    </footer>
  );
}

/* ═══════════════════════════════════════════
   RESPONSIVE CSS
═══════════════════════════════════════════ */
const responsive = `
  .nav-hamburger { display: none; }
  .steps-mobile { display: none; }
  @media (max-width: 900px) {
    .nav-links, .nav-cta { display: none !important; }
    .nav-hamburger { display: block !important; }
    .steps-desktop { display: none !important; }
    .steps-mobile { display: block !important; }
  }
  @media (max-width: 768px) {
    section { padding-left: 24px !important; padding-right: 24px !important; }
  }
`;

/* ═══════════════════════════════════════════
   PAGE
═══════════════════════════════════════════ */
export default function Home() {
  return (
    <>
      <style>{responsive}</style>
      <Hero />
      <Features />
      <DashboardPreview />
      <BuiltForEveryTrader />
      <HowItWorks />
      <Pricing />
      <CTASection />
      <Footer />
    </>
  );
}
