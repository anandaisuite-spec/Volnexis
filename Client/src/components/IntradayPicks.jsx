'use client';
import { useState, useEffect } from 'react';
import { useTheme } from '@/context/ThemeContext';

const API_BASE   = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const REFRESH_MS = 30_000;

const fmtINR = (n) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const fmtPct = (p) => `${p >= 0 ? '+' : ''}${Number(p).toFixed(2)}%`;

export default function IntradayPicks() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [picks,    setPicks]    = useState([]);
  const [isLive,   setIsLive]   = useState(true);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let dead = false;
    const load = () => {
      fetch(`${API_BASE}/api/market/intraday-picks?limit=10`)
        .then((r) => r.json())
        .then((d) => {
          if (dead) return;
          setPicks(Array.isArray(d.picks) ? d.picks : []);
          setIsLive(d.isLive !== false);
          setError(false);
          setLoading(false);
        })
        .catch(() => { if (!dead) { setError(true); setLoading(false); } });
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { dead = true; clearInterval(timer); };
  }, []);

  const green       = isDark ? '#22c55e' : '#16a34a';
  const red         = '#ef4444';
  const textMuted   = isDark ? '#8B95A5' : '#64748b';
  const borderColor = isDark ? '#1F2937' : '#e5e7eb';

  const visible = expanded ? picks.slice(0, 10) : picks.slice(0, 5);

  return (
    <div>
      <h2 style={{ fontSize: '26px', letterSpacing: '-0.03em', margin: '0 0 6px 0' }}>Intraday watch</h2>
      <p style={{ color: textMuted, fontSize: '14px', margin: '0 0 12px 0' }}>
        Ranked by computed range, volume &amp; trend — not advice
      </p>

      {!isLive && !loading && !error && (
        <p style={{ color: textMuted, fontSize: '13px', margin: '0 0 8px 0' }}>Market closed — last session data</p>
      )}

      {loading && <p style={{ color: textMuted, fontSize: '13px', marginTop: '12px' }}>Awaiting live data…</p>}

      {error && !loading && (
        <p style={{ color: textMuted, fontSize: '13px', marginTop: '12px' }}>Intraday ranking unavailable right now.</p>
      )}

      {!loading && !error && visible.length === 0 && (
        <p style={{ color: textMuted, fontSize: '13px', marginTop: '12px' }}>Awaiting live data…</p>
      )}

      {!loading && !error && visible.map((p) => (
        <div key={p.symbol} style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '14px 0', borderBottom: `1px solid ${borderColor}`,
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontWeight: 700, fontSize: '14px' }}>{p.symbol}</span>
              <span style={{
                fontSize: '11px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px',
                background: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
                color: isDark ? '#e6edf3' : '#0f172a',
              }}>{p.score}</span>
            </div>
            {p.reasons?.[0] && (
              <div style={{ color: textMuted, fontSize: '12px', marginTop: '4px' }}>{p.reasons[0]}</div>
            )}
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <strong style={{ fontSize: '14px' }}>₹{fmtINR(p.ltp)}</strong>
            {p.changePct != null && (
              <span style={{
                display: 'block', marginTop: '4px', fontSize: '12px', fontWeight: 700,
                color: p.changePct >= 0 ? green : red,
              }}>{fmtPct(p.changePct)}</span>
            )}
          </div>
        </div>
      ))}

      {!loading && !error && picks.length > 5 && (
        <button
          onClick={() => setExpanded((e) => !e)}
          style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: '12px 0 0',
            color: green, fontSize: '13px', fontWeight: 700,
          }}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}
