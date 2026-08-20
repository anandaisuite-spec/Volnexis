'use client';
import { Loader2 } from 'lucide-react';

export default function AiVisualHistory({ lastVisual, saving, isDark }) {
  const bg      = isDark ? '#080c14' : '#f1f5f9';
  const border  = isDark ? '#1c2128' : '#e2e8f0';
  const text    = isDark ? '#e6edf3' : '#0f172a';
  const muted   = isDark ? '#6b7280' : '#64748b';
  const cardBg  = isDark ? '#0d1117' : '#ffffff';

  return (
    <div style={{
      width: 220,
      flexShrink: 0,
      display: 'flex',
      flexDirection: 'column',
      background: bg,
      borderLeft: `1px solid ${border}`,
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '14px 14px 10px',
        borderBottom: `1px solid ${border}`,
        display: 'flex',
        alignItems: 'center',
        gap: 7,
        flexShrink: 0,
      }}>
        <span style={{ fontSize: 15 }}>🔍</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: text }}>Last Analysis</span>
        {saving && <Loader2 size={12} color="#06b6d4" style={{ marginLeft: 'auto', animation: 'spin 1s linear infinite' }} />}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '10px 10px' }}>
        {!lastVisual ? (
          <div style={{ textAlign: 'center', color: muted, fontSize: 12, marginTop: 24, padding: '0 8px' }}>
            <div style={{ fontSize: 22, marginBottom: 8 }}>📊</div>
            <div>No analysis saved yet.</div>
            <div style={{ marginTop: 4 }}>Ask TradeBot about a stock to save a result.</div>
          </div>
        ) : (
          <div style={{
            background: cardBg,
            border: `1px solid ${border}`,
            borderRadius: 10,
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}>
            {/* Symbol badge */}
            {lastVisual.symbol && (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(6,182,212,0.1)',
                border: '1px solid rgba(6,182,212,0.25)',
                borderRadius: 6,
                padding: '3px 9px',
                alignSelf: 'flex-start',
              }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#06b6d4' }}>{lastVisual.symbol}</span>
              </div>
            )}

            {/* Query */}
            {lastVisual.query && (
              <div style={{ fontSize: 11, color: muted, lineHeight: 1.5, fontStyle: 'italic' }}>
                "{lastVisual.query}"
              </div>
            )}

            {/* Mode badge */}
            {lastVisual.mode && (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: lastVisual.mode === 'advanced' ? 'rgba(139,92,246,0.1)' : 'rgba(16,185,129,0.1)',
                border: `1px solid ${lastVisual.mode === 'advanced' ? 'rgba(139,92,246,0.3)' : 'rgba(16,185,129,0.3)'}`,
                borderRadius: 5,
                padding: '2px 8px',
                alignSelf: 'flex-start',
              }}>
                <span style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: lastVisual.mode === 'advanced' ? '#8b5cf6' : '#10b981',
                  textTransform: 'capitalize',
                }}>{lastVisual.mode}</span>
              </div>
            )}

            {/* Response summary — first text block */}
            {Array.isArray(lastVisual.response) && lastVisual.response.length > 0 && (
              <div style={{ fontSize: 11, color: isDark ? '#c9d1d9' : '#374151', lineHeight: 1.55 }}>
                {lastVisual.response.find(b => b.type === 'text')?.value ?? ''}
              </div>
            )}

            {/* Bias */}
            {Array.isArray(lastVisual.response) && lastVisual.response.find(b => b.type === 'bias') && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ fontSize: 13 }}>💡</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#f59e0b' }}>
                  {lastVisual.response.find(b => b.type === 'bias').label}
                </span>
              </div>
            )}

            {/* Timestamp */}
            {lastVisual.scannedAt && (
              <div style={{ fontSize: 10, color: muted, marginTop: 2 }}>
                Saved {new Date(lastVisual.scannedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </div>
            )}
          </div>
        )}
      </div>

      <style>{`@keyframes spin { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }`}</style>
    </div>
  );
}
