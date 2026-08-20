'use client';
import { useState, useEffect } from 'react';
import { useMarketData } from '@/context/MarketDataContext';
import { useTheme } from '@/context/ThemeContext';
import { RING_GREEN, RING_RED, ringCardColors, accentTint } from '@/lib/ringCardTheme';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// Server bucket keys → readable tile names (must cover every key in
// Server/services/sectorBreadth.js SECTOR_INDEX_LABEL). Exported for
// reuse wherever sector keys are shown (e.g. market-news AI insights).
export const SECTOR_DISPLAY_NAME = {
  BANKING:       'Bank',
  'PSU BANK':    'PSU Bank',
  'FIN SERVICE': 'Finance',
  IT:            'IT',
  FMCG:          'FMCG',
  PHARMA:        'Pharma',
  REALTY:        'Realty',
  METAL:         'Metal',
  ENERGY:        'Energy',
  MEDIA:         'Media',
  AUTO:          'Auto',
};

function relTime(iso) {
  if (!iso) return '';
  const secs = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (secs < 10)  return 'just now';
  if (secs < 60)  return `${secs}s ago`;
  return `${Math.round(secs / 60)}m ago`;
}

function fmtSigned(p) {
  return `${p >= 0 ? '+' : ''}${Number(p).toFixed(2)}%`;
}

/**
 * SectorPulse — real per-sector breadth card.
 *
 * variant="full" (default): every tracked sector, dashboard sizing.
 * variant="compact" + limit=N: top N/2 gainers and bottom N/2 sectors
 *   by real changePct in a denser layout (used on Market News).
 *   Colors ALWAYS follow each sector's own real changePct sign — a
 *   still-positive sector shown in the "weakest" half stays green.
 * Same data path in both variants: /api/market/sector-breadth +
 * SECTOR_BREADTH_UPDATE WS push. Display-only difference.
 */
export default function SectorPulse({ variant = 'full', limit = 6 }) {
  const compact = variant === 'compact';
  const { sectorBreadth } = useMarketData();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  // One-time REST fallback: if the WS push hasn't arrived shortly after
  // mount (socket still connecting), fetch once — then WS takes over.
  const [fallback, setFallback] = useState(null);
  const [error,    setError]    = useState(false);

  useEffect(() => {
    if (sectorBreadth) return;
    const t = setTimeout(() => {
      fetch(`${API_BASE}/api/market/sector-breadth`)
        .then((r) => r.json())
        .then((d) => { if (Array.isArray(d.sectors)) setFallback(d); else setError(true); })
        .catch(() => setError(true));
    }, 2_000);
    return () => clearTimeout(t);
  }, [sectorBreadth]);

  // Re-render every 5s so the "Updated Xs ago" footer stays honest.
  const [, forceTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => forceTick((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, []);

  const data    = sectorBreadth ?? fallback;
  const loading = !data && !error;

  const { textMuted, textMain, trackColor: trackCol, gradientBase } = ringCardColors(isDark);
  const dividerCol = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)';

  // ── Variant sizing tokens ─────────────────────────────────────────
  const RING = compact ? 34   : 40;     // ring box px
  const R    = compact ? 13.5 : 16.5;   // ring radius
  const CIRC = 2 * Math.PI * R;
  const SZ = compact ? {
    heading: 17, headingMb: 10, counts: 15, tilePad: '8px 9px', tileGap: 9,
    name: 12, pct: 12.5, countsRow: 10, ringNum: 10, ringLabel: 6.5,
    changeLabel: 7.5, footerMt: 12, footer: 11, gridGap: 9, stroke: 3.5,
  } : {
    heading: 27, headingMb: 18, counts: 22, tilePad: '11px 11px', tileGap: 9,
    name: 13, pct: 14, countsRow: 11, ringNum: 11, ringLabel: 7,
    changeLabel: 8.5, footerMt: 18, footer: 12, gridGap: 12, stroke: 4,
  };

  // ── Sector selection ──────────────────────────────────────────────
  // Compact: top half by real changePct + bottom half by real changePct.
  // If fewer sectors are negative than the bottom slots, the "weakest"
  // half simply contains the least-positive sectors — their coloring
  // below still follows their own real sign (never forced red).
  let sectors = data?.sectors ?? [];
  if (compact && sectors.length > limit) {
    const sorted = [...sectors].sort(
      (a, b) => (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity),
    );
    const half = Math.max(1, Math.floor(limit / 2));
    const picked = [...sorted.slice(0, half), ...sorted.slice(-half)];
    const seen = new Set();
    sectors = picked.filter((s) => !seen.has(s.name) && seen.add(s.name));
  }

  return (
    <div style={{ maxWidth: 820 }}>
      <style>{`
        @keyframes sp-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50%      { opacity: 0.5; transform: scale(0.8); }
        }
        @media (max-width: 640px) {
          .sp-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: SZ.headingMb, gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: compact ? 4 : 6 }}>
            <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', color: RING_GREEN }}>Market Pulse</span>
            <span style={{
              width: 5, height: 5, borderRadius: '50%', background: RING_GREEN,
              boxShadow: `0 0 10px 2px ${accentTint(RING_GREEN, 0.7)}`,
              animation: 'sp-pulse 1.8s ease-in-out infinite',
            }} />
          </div>
          <h2 style={{ fontWeight: 800, fontSize: SZ.heading, letterSpacing: '-0.6px', margin: 0, color: textMain }}>
            {compact ? 'Top movers by sector' : 'Sectors trending today'}
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 12 : 16 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: SZ.counts, fontWeight: 700, color: RING_GREEN, lineHeight: 1.2 }}>
              {data ? data.totalAdvancingSectors : '—'}
            </div>
            <div style={{ fontSize: compact ? 10 : 11, textTransform: 'uppercase', color: textMuted }}>Advancing</div>
          </div>
          <div style={{ width: 1, alignSelf: 'stretch', background: dividerCol }} />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: SZ.counts, fontWeight: 700, color: RING_RED, lineHeight: 1.2 }}>
              {data ? data.totalDecliningSectors : '—'}
            </div>
            <div style={{ fontSize: compact ? 10 : 11, textTransform: 'uppercase', color: textMuted }}>Declining</div>
          </div>
        </div>
      </div>

      {loading && <p style={{ color: textMuted, fontSize: '13px', margin: 0 }}>Awaiting live data…</p>}
      {error && !loading && !data && (
        <p style={{ color: textMuted, fontSize: '13px', margin: 0 }}>Sector breadth unavailable right now.</p>
      )}

      {/* Sector cards */}
      {data && (
        <>
          <div className="sp-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: SZ.gridGap }}>
            {sectors.map((s) => {
              // Every color on the card follows the ONE authoritative number:
              // the real sector-index changePct (accent bar, gradient, ring,
              // UP/DOWN label, 1D CHANGE all agree) — never the display slot.
              // When changePct is null (no prev-close baseline available), the
              // tile reads NEUTRAL grey — never a false green stand-in.
              const known  = s.changePct != null;
              const up     = known && s.changePct >= 0;
              const accent = !known ? textMuted : up ? RING_GREEN : RING_RED;

              const denom     = s.advancers + s.decliners;
              const frac      = denom > 0 ? s.advancers / denom : null;   // breadth fill — unchanged metric
              const baseColor = up ? RING_RED : RING_GREEN;               // opposite-color undertone

              // Divergence: tracked-sample majority moved opposite the index
              const breadthUp  = s.breadthPct != null && s.breadthPct >= 50;
              const diverges   = s.breadthPct != null && breadthUp !== up;

              return (
                <div
                  key={s.name}
                  title={s.trackedCount < 5 ? `Based on ${s.trackedCount} tracked stock${s.trackedCount === 1 ? '' : 's'}` : undefined}
                  style={{
                    position: 'relative', overflow: 'hidden',
                    display: 'flex', alignItems: 'center', gap: SZ.tileGap,
                    padding: SZ.tilePad, borderRadius: compact ? 12 : 14,
                    background: `linear-gradient(135deg, ${accentTint(accent, isDark ? 0.07 : 0.06)}, ${gradientBase})`,
                    border: `1px solid ${accentTint(accent, 0.18)}`,
                  }}
                >
                  {/* Accent bar */}
                  <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: accent }} />

                  {/* Breadth ring — fill = advancers share; color = index direction */}
                  <div style={{ position: 'relative', width: RING, height: RING, flexShrink: 0 }}>
                    <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} style={{ transform: 'rotate(-90deg)' }}>
                      <circle cx={RING / 2} cy={RING / 2} r={R} fill="none" stroke={trackCol} strokeWidth={SZ.stroke} />
                      {frac != null && (
                        <>
                          <circle cx={RING / 2} cy={RING / 2} r={R} fill="none" stroke={baseColor} strokeWidth={SZ.stroke} opacity="0.85" />
                          <circle
                            cx={RING / 2} cy={RING / 2} r={R} fill="none"
                            stroke={accent} strokeWidth={SZ.stroke} strokeLinecap="round"
                            strokeDasharray={`${frac * CIRC} ${CIRC}`}
                          />
                        </>
                      )}
                    </svg>
                    <div style={{
                      position: 'absolute', inset: 0,
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    }}>
                      <span style={{ fontSize: SZ.ringNum, fontWeight: 700, color: textMain, lineHeight: 1 }}>
                        {s.breadthPct != null ? Math.round(s.breadthPct) : '—'}
                      </span>
                      {s.breadthPct != null && (
                        <span style={{ fontSize: SZ.ringLabel, color: accent, lineHeight: 1.4 }}>{up ? 'UP' : 'DOWN'}</span>
                      )}
                    </div>
                    {diverges && (
                      <span
                        title={`Tracked sample (${s.trackedCount}) moved opposite the index`}
                        style={{
                          position: 'absolute', top: 0, right: 0,
                          width: 7, height: 7, borderRadius: '50%',
                          background: textMuted, opacity: 0.8, cursor: 'help',
                        }}
                      />
                    )}
                  </div>

                  {/* Name + breadth counts */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="sp-name" style={{
                      fontSize: SZ.name, fontWeight: 600, color: textMain,
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                      overflow: 'hidden', lineHeight: 1.25,
                    }}>
                      {SECTOR_DISPLAY_NAME[s.name] ?? s.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '7px', fontSize: SZ.countsRow, fontWeight: 600, marginTop: '3px' }}>
                      <span style={{ color: RING_GREEN, whiteSpace: 'nowrap' }}>▲ {s.advancers}</span>
                      <span style={{ color: RING_RED, whiteSpace: 'nowrap' }}>▼ {s.decliners}</span>
                      {s.trackedCount < 5 && (
                        <span style={{ color: textMuted, fontSize: '9px', fontWeight: 500 }}>(of {s.trackedCount})</span>
                      )}
                    </div>
                  </div>

                  {/* 1D change */}
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: SZ.pct, fontWeight: 700, color: s.changePct != null ? accent : textMuted }}>
                      {s.changePct != null ? fmtSigned(s.changePct) : '—'}
                    </div>
                    <div style={{ fontSize: SZ.changeLabel, letterSpacing: '0.4px', color: textMuted }}>1D CHANGE</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: SZ.footerMt }}>
            <span style={{ color: textMuted, fontSize: SZ.footer }}>
              {compact ? `Top ${sectors.length} of ${data.sectors.length} sectors · ` : ''}Updated {relTime(data.generatedAt)} · NSE sectoral indices
            </span>
          </div>
        </>
      )}
    </div>
  );
}
