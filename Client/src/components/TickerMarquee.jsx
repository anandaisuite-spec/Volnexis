'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * TickerMarquee — a measured, seamless marquee.
 *
 * Structure: outer clip (overflow hidden) → animated track (flex, no gap)
 * → exactly TWO group divs. translateX(0 → -50%) loops perfectly because
 * the two groups are byte-identical, and each group ends with a
 * paddingRight that replaces the inter-item gap at the wrap boundary — so
 * the last item of group A is separated from the first item of group B by
 * exactly the same spacing as any other pair, with no seam jump.
 *
 * K-repetition: each group repeats the base `tickerItems` K times, where
 * K = ceil(containerWidth / baseWidth) so one group always spans at least
 * the full viewport — no blank gap after the last item on wide screens.
 *
 * Speed is content-width-independent: animationDuration = groupWidth / 60
 * (≈60px/s).
 */
export default function TickerMarquee({ tickerItems, isDark, green, red }) {
  const clipRef  = useRef(null);   // outer container (measures available width)
  const baseRef  = useRef(null);   // one base sequence (measures its scrollWidth)
  const [K, setK]         = useState(2);
  const [groupW, setGroupW] = useState(0);

  // Measure base sequence + container, recompute K. Runs after layout and on resize.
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
    // Re-measure when the item set changes (widths depend on content).
  }, [tickerItems]);

  // ≈60px/s → constant visual speed regardless of how wide a group is.
  const durationSec = groupW > 0 ? groupW / 60 : 28;

  const renderPill = (item, key) => (
    <div key={key} style={{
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
        background: item.up ? green : red,
        boxShadow: `0 0 0 3px ${item.up ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)'}, 0 0 8px ${item.up ? 'rgba(34,197,94,0.4)' : 'rgba(239,68,68,0.4)'}`,
        flexShrink: 0,
      }} />
      <div>
        <div style={{ fontSize: '10.5px', fontWeight: 700, marginBottom: '1px', letterSpacing: '0.04em', color: isDark ? 'rgba(255,255,255,0.6)' : 'rgba(15,23,42,0.55)' }}>{item.name}</div>
        <div style={{ fontSize: '11.5px', fontWeight: 800, color: item.up ? green : red }}>
          {item.price} <span style={{ fontWeight: 600, fontSize: '10.5px' }}>{item.change}</span>
        </div>
      </div>
    </div>
  );

  // One group = K copies of the base sequence, laid out flat.
  const renderGroup = (groupKey, ariaHidden) => (
    <div
      aria-hidden={ariaHidden || undefined}
      style={{ display: 'flex', gap: '10px', paddingRight: '10px', flexShrink: 0 }}
    >
      {Array.from({ length: K }).flatMap((_, rep) =>
        tickerItems.map((item, i) => renderPill(item, `${groupKey}-${rep}-${i}`)),
      )}
    </div>
  );

  return (
    <div ref={clipRef} style={{ position: 'relative', zIndex: 1, overflow: 'hidden', width: '100%' }}>
      {/* Hidden probe: exactly one base sequence, measured for baseWidth.
          position:absolute keeps it out of layout but scrollWidth is real. */}
      <div
        ref={baseRef}
        aria-hidden="true"
        style={{
          position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
          display: 'flex', gap: '10px', top: 0, left: 0, whiteSpace: 'nowrap',
        }}
      >
        {tickerItems.map((item, i) => renderPill(item, `probe-${i}`))}
      </div>

      <div style={{
        display: 'flex',
        width: 'max-content',
        animation: `ticker-scroll ${durationSec}s linear infinite`,
        willChange: 'transform',
      }}>
        {renderGroup('a', false)}
        {renderGroup('b', true)}
      </div>
    </div>
  );
}
