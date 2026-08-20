'use client';

export default function SignalCard({ signal, data, compact = false }) {
  // Accept both `signal` and `data` prop names
  const raw = signal ?? data;
  if (!raw) return null;

  const action     = raw.action     ?? raw.decision  ?? 'WAIT';
  const stock      = raw.stock      ?? raw.symbol    ?? 'Unknown';
  const price      = raw.price      ?? null;
  const entry      = raw.entry      != null ? raw.entry      : null;
  const stopLoss   = raw.stopLoss   != null ? raw.stopLoss   : (raw.stop_loss != null ? raw.stop_loss : null);
  const target     = raw.target     != null ? raw.target     : null;
  const risk       = raw.risk       ?? 'Medium';
  const confidence = raw.confidence ?? 0;
  const trend      = raw.trend      ?? raw.market?.trend ?? 'Sideways';
  const volume     = raw.volume     ?? raw.volume_desc ?? 'Low Activity';
  const reason     = raw.reason     ?? raw.beginner_reason ?? raw.advanced_summary ?? '';
  const positionNote = typeof raw.positionNote === 'string' && raw.positionNote.trim() ? raw.positionNote : null;

  const isUp   = action === 'BUY';
  const isDown = action === 'SELL';

  const dotColor    = isUp ? '#22c55e' : isDown ? '#ef4444' : '#f59e0b';
  const borderColor = isUp ? '#22c55e' : isDown ? '#ef4444' : '#f59e0b';
  const bgColor     = isUp ? 'rgba(34,197,94,0.06)' : isDown ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.06)';

  const trendIcon = trend.toLowerCase().includes('up')   ? '📈' :
                    trend.toLowerCase().includes('down') ? '📉' : '↔️';
  const confColor = confidence >= 70 ? '#22c55e' : confidence >= 50 ? '#f59e0b' : '#ef4444';

  const fmt = (v) => (v != null ? `₹${v}` : '—');

  return (
    <div style={{
      background: bgColor,
      border: `1px solid ${borderColor}`,
      borderRadius: '16px',
      padding: '20px',
      width: '100%',
      maxWidth: compact ? '300px' : '360px',
      fontFamily: 'inherit',
      boxSizing: 'border-box',
    }}>

      {/* Approach-to-close caution (server-set from real IST market hours) */}
      {typeof raw.closingCaution === 'string' && raw.closingCaution ? (
        <div style={{
          background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)',
          color: '#f59e0b', borderRadius: 10, padding: '8px 10px',
          fontSize: 12, lineHeight: 1.45, marginBottom: 14,
        }}>
          {raw.closingCaution}
        </div>
      ) : null}

      {/* Action line */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px' }}>
        <div style={{ width: 14, height: 14, borderRadius: '50%', background: dotColor, flexShrink: 0 }} />
        <span style={{ color: '#f1f5f9', fontSize: 16, fontWeight: 700 }}>
          {action} – {stock}
        </span>
        {price != null && (
          <span style={{ color: '#64748b', fontSize: 12, marginLeft: 'auto', flexShrink: 0 }}>₹{price}</span>
        )}
      </div>

      {/* Entry / SL / Target */}
      <div style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Row label="Entry:"      value={fmt(entry)}    color="#f1f5f9" />
        <Row label="🔴  SL:"     value={fmt(stopLoss)} color={stopLoss != null ? '#ef4444' : '#64748b'} />
        <Row label="🎯  Target:" value={fmt(target)}   color={target   != null ? '#22c55e' : '#64748b'} />
      </div>

      {/* Risk + Confidence */}
      <div style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Row label="⚠️  Risk:"       value={risk}            color="#f1f5f9" />
        <Row label="📊  Confidence:" value={`${confidence}%`} color={confColor} />
      </div>

      {/* Trend + Volume */}
      <div style={{ marginBottom: reason ? 16 : 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Row label={`${trendIcon}  Trend:`} value={trend}  color="#f1f5f9" />
        <Row label="📦  Volume:"            value={volume} color="#f1f5f9" />
      </div>

      {/* Reason */}
      {reason ? (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12 }}>
          <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 4 }}>Reason:</div>
          <div style={{ color: '#e2e8f0', fontSize: 13, lineHeight: 1.5 }}>{reason}</div>
        </div>
      ) : null}

      {/* Your position */}
      {positionNote ? (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12, marginTop: reason ? 12 : 0 }}>
          <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 4 }}>Your position:</div>
          <div style={{ color: '#e2e8f0', fontSize: 13, lineHeight: 1.5 }}>{positionNote}</div>
        </div>
      ) : null}

      {/* Fundamentals — real Upstox key ratios vs sector (attached server-side) */}
      {Array.isArray(raw.fundamentals?.ratios) && raw.fundamentals.ratios.length > 0 ? (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12, marginTop: 12 }}>
          <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 6 }}>Fundamentals (vs sector):</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {raw.fundamentals.ratios.slice(0, 4).map((r) => (
              <div key={r.name} style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <span style={{ color: '#94a3b8', fontSize: 12, minWidth: 90 }}>{r.name}</span>
                <span style={{ color: '#e2e8f0', fontSize: 12.5, fontWeight: 600 }}>{r.company}</span>
                <span style={{ color: '#64748b', fontSize: 11.5 }}>sector {r.sector}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Recent news — real Upstox instrument news (attached server-side) */}
      {Array.isArray(raw.news) && raw.news.length > 0 ? (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12, marginTop: 12 }}>
          <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 6 }}>Recent news:</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {raw.news.slice(0, 3).map((n, i) => (
              n.link
                ? <a key={i} href={n.link} target="_blank" rel="noreferrer" style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.45, textDecoration: 'none' }}>• {n.heading}</a>
                : <span key={i} style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 1.45 }}>• {n.heading}</span>
            ))}
          </div>
        </div>
      ) : null}

      {/* SEBI-safe footnote on fundamental/news data */}
      {(raw.fundamentals || (Array.isArray(raw.news) && raw.news.length)) ? (
        <div style={{ marginTop: 10, color: '#64748b', fontSize: 10, lineHeight: 1.4 }}>
          Reported figures &amp; computed data from Upstox — not investment advice.
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, value, color }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
      <span style={{ color: '#94a3b8', fontSize: 13, minWidth: 110 }}>{label}</span>
      <span style={{ color: color ?? '#f1f5f9', fontSize: 15, fontWeight: 600 }}>{value}</span>
    </div>
  );
}
