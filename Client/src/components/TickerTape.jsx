'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMarketData } from '@/context/MarketDataContext';

const INDEX_KEYS = ['NIFTY 50', 'SENSEX', 'NIFTY BANK', 'MIDCAP 100', 'INDIA VIX'];

const LABEL_MAP = {
  'NIFTY 50':   'NIFTY',
  'SENSEX':     'SENSEX',
  'NIFTY BANK': 'BANKNIFTY',
  'MIDCAP 100': 'MIDCAP',
  'INDIA VIX':  'VIX',
};

function buildItems(indices, movers) {
  const list = [];

  for (const key of INDEX_KEYS) {
    const idx = indices?.[key];
    if (!idx?.ltp) continue;
    list.push({
      symbol:    LABEL_MAP[key] ?? key,
      ltp:       idx.ltp,
      change:    idx.change    ?? null,
      changePct: idx.changePct ?? 0,
    });
  }

  const gainers = movers?.gainers?.slice(0, 3) ?? [];
  const losers  = movers?.losers?.slice(0, 3)  ?? [];

  for (const m of [...gainers, ...losers]) {
    list.push({
      symbol:    m.symbol,
      ltp:       m.ltp       ?? null,
      change:    null,
      changePct: m.changePct ?? 0,
    });
  }

  return list;
}

// One ticker item pill (symbol · ltp · change), with a leading separator
// dot on EVERY item — moving the dot off the "i > 0" guard means the wrap
// boundary between group A's last item and group B's first item keeps its
// separator, so no missing dot shows at the seam.
function tickerPill(item, key) {
  const up    = item.changePct >= 0;
  const color = up ? '#22c55e' : '#ef4444';
  const arrow = up ? '▲' : '▼';
  const pct   = item.changePct != null
    ? `${up ? '+' : ''}${Number(item.changePct).toFixed(2)}%`
    : null;
  const chg   = item.change != null
    ? `${up ? '+' : ''}${Number(item.change).toFixed(2)}`
    : null;

  return (
    <div key={key} style={{
      display: 'flex', alignItems: 'center', gap: '5px',
      fontSize: '12px', fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace', userSelect: 'none',
    }}>
      <span style={{ color: 'rgba(255,255,255,0.18)', marginRight: '6px', fontSize: '8px' }}>●</span>
      <span style={{ color: 'rgba(255,255,255,0.55)', fontWeight: 700, letterSpacing: '0.04em' }}>
        {item.symbol}
      </span>
      <span style={{ color: 'rgba(255,255,255,0.85)', fontWeight: 600 }}>
        {item.ltp != null
          ? Number(item.ltp).toLocaleString('en-IN', { maximumFractionDigits: 2 })
          : '—'}
      </span>
      {pct && (
        <span style={{ color, fontWeight: 700 }}>
          {arrow}{chg ? ` ${chg}` : ''} ({pct})
        </span>
      )}
    </div>
  );
}

export default function TickerTape() {
  const { indices, movers } = useMarketData();
  const [items, setItems] = useState(() => buildItems(indices, movers));
  const indicesRef = useRef(indices);
  const moversRef  = useRef(movers);

  const clipRef = useRef(null);   // outer clip — measures available width
  const baseRef = useRef(null);   // one base sequence — measures its scrollWidth
  const [K, setK]           = useState(2);
  const [groupW, setGroupW] = useState(0);

  // Keep refs current so the interval always reads the latest data
  useEffect(() => { indicesRef.current = indices; }, [indices]);
  useEffect(() => { moversRef.current  = movers;  }, [movers]);

  // Rebuild items every 3s — decouples content refresh from scroll animation
  useEffect(() => {
    const tick = () => setItems(buildItems(indicesRef.current, moversRef.current));
    tick();
    const id = setInterval(tick, 3_000);
    return () => clearInterval(id);
  }, []);

  // Measure base sequence + container → K = ceil(container / base) so one
  // group always spans the full width (no blank gap), recompute on resize.
  useLayoutEffect(() => {
    const clip = clipRef.current;
    const base = baseRef.current;
    if (!clip || !base) return;
    const measure = () => {
      const containerWidth = clip.offsetWidth;
      const baseWidth      = base.scrollWidth;
      if (baseWidth <= 0 || containerWidth <= 0) return;
      const nextK = Math.max(1, Math.ceil(containerWidth / baseWidth));
      setK(nextK);
      setGroupW(baseWidth * nextK);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(clip);
    return () => ro.disconnect();
  }, [items]);

  // ≈60px/s constant speed regardless of content width.
  const durationSec = groupW > 0 ? groupW / 60 : 55;

  // One group = K copies of the base item sequence, laid out flat with a
  // trailing paddingRight that replaces the cross-boundary gap so -50%
  // lands pixel-perfect (matches TickerMarquee's seam fix).
  const renderGroup = (groupKey, ariaHidden) => (
    <div
      aria-hidden={ariaHidden || undefined}
      style={{ display: 'flex', gap: '32px', paddingRight: '32px', alignItems: 'center', flexShrink: 0 }}
    >
      {Array.from({ length: K }).flatMap((_, rep) =>
        items.map((item, i) => tickerPill(item, `${groupKey}-${rep}-${i}`)),
      )}
    </div>
  );

  return (
    <div
      style={{
        position:     'fixed',
        top:          80,
        left:         0,
        right:        0,
        zIndex:       150,
        overflow:     'hidden',
        height:       '34px',
        background:   'linear-gradient(90deg, #0d0f1c 0%, #111827 50%, #0d0f1c 100%)',
        borderBottom: '1px solid rgba(255,255,255,0.07)',
        display:      'flex',
        alignItems:   'center',
      }}
    >
      {/* Fade edges */}
      <div style={{
        position:   'absolute', left: 0, top: 0, bottom: 0, width: '60px', zIndex: 1,
        background: 'linear-gradient(90deg, #0d0f1c 0%, transparent 100%)',
        pointerEvents: 'none',
      }} />
      <div style={{
        position:   'absolute', right: 0, top: 0, bottom: 0, width: '60px', zIndex: 1,
        background: 'linear-gradient(90deg, transparent 0%, #0d0f1c 100%)',
        pointerEvents: 'none',
      }} />

      {items.length === 0 ? (
        <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.25)', paddingLeft: '20px', fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace' }}>
          Market data connecting…
        </span>
      ) : (
        <div ref={clipRef} style={{ position: 'relative', overflow: 'hidden', width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}>
          {/* Hidden probe — one base sequence, measured for baseWidth */}
          <div
            ref={baseRef}
            aria-hidden="true"
            style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', display: 'flex', gap: '32px', top: 0, left: 0, whiteSpace: 'nowrap' }}
          >
            {items.map((item, i) => tickerPill(item, `probe-${i}`))}
          </div>

          <div style={{
            display: 'flex',
            width: 'max-content',
            whiteSpace: 'nowrap',
            animation: `ticker-scroll ${durationSec}s linear infinite`,
            willChange: 'transform',
          }}>
            {renderGroup('a', false)}
            {renderGroup('b', true)}
          </div>
        </div>
      )}
    </div>
  );
}
