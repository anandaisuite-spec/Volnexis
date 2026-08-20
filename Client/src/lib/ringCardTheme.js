// Shared theming for the "ring card" components (SectorPulse, MarketAction,
// and any future ring-card section). Values extracted verbatim from those
// components — changing anything here changes all ring cards together.

export const RING_GREEN = '#2fe6a8';
export const RING_RED   = '#ff6a5a';

export function ringCardColors(isDark) {
  return {
    green:        RING_GREEN,
    red:          RING_RED,
    gradientBase: isDark ? 'rgba(16,25,42,0.6)' : 'rgba(255,255,255,0.9)',
    trackColor:   isDark ? '#1a2740' : '#e2e8f0',
    textMuted:    isDark ? '#8B95A5' : '#64748b',
    textMain:     isDark ? '#f1f5f9' : '#0f172a',
  };
}

// rgba(<accent>, alpha) string from a hex accent — replaces the hand-built
// `rgba(${GREEN_RGB},…)` strings both components used to assemble.
// '#2fe6a8' → 'rgba(47,230,168,<a>)', '#ff6a5a' → 'rgba(255,106,90,<a>)'.
export function accentTint(color, alpha) {
  const hex = color.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
