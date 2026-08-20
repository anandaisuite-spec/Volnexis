'use client';
import { useState, useEffect } from 'react';
import { useMarketData } from '@/context/MarketDataContext';
import { useTheme } from '@/context/ThemeContext';
import { RING_GREEN, RING_RED, ringCardColors, accentTint } from '@/lib/ringCardTheme';

const R    = 24;
const CIRC = 2 * Math.PI * R;   // ≈ 150.80

function fmtINR(n)   { return Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
function fmtSigned(p) { return `${p >= 0 ? '+' : ''}${Number(p).toFixed(2)}%`; }

// Identical formula to the server's utils/dayRange.js — used only as a
// fallback when a mover entry predates the enriched payload (same real data).
function dayRangePct(ltp, low, high) {
  if (ltp == null || low == null || high == null || high <= low) return null;
  return Math.max(0, Math.min(100, Math.round(((ltp - low) / (high - low)) * 100)));
}

function relTime(ts) {
  if (!ts) return '';
  const mins = Math.round((Date.now() - ts) / 60_000);
  return mins < 1 ? 'just now' : `${mins}m ago`;
}

export default function MarketAction() {
  const { movers, equityTicks } = useMarketData();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [tab, setTab] = useState('gainers');
  const [receivedAt, setReceivedAt] = useState(null);

  const gainers = movers?.gainers ?? [];
  const losers  = movers?.losers  ?? [];

  useEffect(() => {
    if (gainers.length > 0 || losers.length > 0) setReceivedAt(Date.now());
  }, [movers]);   // eslint-disable-line react-hooks/exhaustive-deps

  const { textMuted, textMain, trackColor: trackCol, gradientBase } = ringCardColors(isDark);
  const pillTrack  = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
  const pillBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';

  const isGainers = tab === 'gainers';
  const list      = isGainers ? gainers : losers;
  const loading   = gainers.length === 0 && losers.length === 0;

  return (
    <div>
      <style>{`
        @media (max-width: 640px) {
          .ma-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap', marginBottom: '18px' }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: 700, letterSpacing: '-0.01em', margin: 0, color: textMain }}>Market movers</h1>
          <p style={{ fontSize: '13px', color: textMuted, margin: '4px 0 0' }}>
            {loading ? 'Nifty 50 universe' : `${list.length} stocks trending ${isGainers ? 'up' : 'down'} today`}
          </p>
        </div>

        {/* Pill toggle */}
        <div style={{ display: 'flex', padding: '4px', borderRadius: '12px', background: pillTrack, border: `1px solid ${pillBorder}`, gap: '2px' }}>
          {[
            { key: 'gainers', label: 'Gainers', accent: RING_GREEN },
            { key: 'losers',  label: 'Losers',  accent: RING_RED },
          ].map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                style={{
                  border: 'none', cursor: 'pointer', borderRadius: '9px',
                  padding: '7px 16px', fontSize: '13px', fontWeight: 700,
                  background: active ? t.accent : 'transparent',
                  color: active ? '#0B0E14' : textMuted,
                  transition: 'background 0.15s, color 0.15s',
                }}
              >{t.label}</button>
            );
          })}
        </div>
      </div>

      {loading && <p style={{ color: textMuted, fontSize: '13px', margin: 0 }}>Awaiting live data…</p>}

      {/* Mover cards */}
      {!loading && (
        <>
          <div className="ma-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
            {list.map((m) => {
              const up     = (m.changePct ?? 0) >= 0;
              const accent = up ? RING_GREEN : RING_RED;

              // Prefer server-enriched fields; fall back to the equity tick
              // (same real quote data) for movers from older snapshots.
              const eq    = equityTicks?.[m.symbol];
              const high  = m.high ?? eq?.high ?? null;
              const low   = m.low  ?? eq?.low  ?? null;
              const range = m.dayRangePct ?? dayRangePct(m.ltp, low, high);

              return (
                <div key={m.symbol} style={{
                  position: 'relative', overflow: 'hidden',
                  display: 'flex', alignItems: 'center', gap: '16px',
                  padding: '16px 20px', borderRadius: '16px',
                  background: `linear-gradient(135deg, ${accentTint(accent, isDark ? 0.07 : 0.06)} 0%, ${gradientBase} 75%)`,
                  border: `1px solid ${accentTint(accent, 0.15)}`,
                }}>
                  {/* Accent bar */}
                  <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: accent }} />

                  {/* Day-range ring */}
                  <div style={{ position: 'relative', width: 58, height: 58, flexShrink: 0 }}>
                    <svg width="58" height="58" viewBox="0 0 58 58" style={{ transform: 'rotate(-90deg)' }}>
                      <circle cx="29" cy="29" r={R} fill="none" stroke={trackCol} strokeWidth="5" />
                      {range != null && (
                        <circle
                          cx="29" cy="29" r={R} fill="none"
                          stroke={accent} strokeWidth="5" strokeLinecap="round"
                          strokeDasharray={`${(range / 100) * CIRC} ${CIRC}`}
                        />
                      )}
                    </svg>
                    <div style={{
                      position: 'absolute', inset: 0,
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    }}>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: textMain, lineHeight: 1 }}>
                        {range != null ? `${range}%` : '—'}
                      </span>
                      <span style={{ fontSize: '8px', color: textMuted, lineHeight: 1.5, letterSpacing: '0.4px' }}>RANGE</span>
                    </div>
                  </div>

                  {/* Symbol + price + day range values */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: textMain, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {m.symbol}
                    </div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: textMain, marginTop: '3px' }}>
                      ₹{fmtINR(m.ltp)}
                    </div>
                    <div style={{ fontSize: '11px', color: textMuted, marginTop: '2px' }}>
                      {high != null && low != null ? `H ₹${fmtINR(high)} · L ₹${fmtINR(low)}` : 'range n/a'}
                    </div>
                  </div>

                  {/* 1D change */}
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: '17px', fontWeight: 700, color: accent }}>
                      {m.changePct != null ? fmtSigned(m.changePct) : '—'}
                    </div>
                    <div style={{ fontSize: '10px', letterSpacing: '0.4px', color: textMuted }}>1D CHANGE</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '18px' }}>
            <span style={{ color: textMuted, fontSize: '12px' }}>
              Updated {relTime(receivedAt)} · NSE equities
            </span>
            {/* "Full list →" omitted — no all-stocks view exists in the app */}
          </div>
        </>
      )}
    </div>
  );
}
