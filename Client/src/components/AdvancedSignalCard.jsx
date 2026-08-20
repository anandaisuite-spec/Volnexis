'use client';

/**
 * AdvancedSignalCard — richer signal card for advanced-mode users.
 * Renders the server-computed `advanced` block (indicatorEngine math:
 * EMA20/50 crossover, Supertrend, RSI, MACD crossover, VWAP support,
 * volume spike, resistance/breakout, RR + risk level) plus an optional
 * AI Summary that the server constrains to describe only these values.
 *
 * Every boolean condition shows its REAL state: green check only when
 * genuinely true, red/grey cross when false, "—" when not computable.
 * The beginner SignalCard is untouched — routing happens at the render
 * site based on the user's experience level.
 */

import { useState } from 'react';
import { Check, X, Minus, Copy } from 'lucide-react';

const GREEN = '#22c55e';
const RED   = '#ef4444';
const AMBER = '#f59e0b';
const MUTED = '#94a3b8';

function fmt(v) {
  return v != null ? `₹${Number(v).toLocaleString('en-IN')}` : '—';
}

// A condition row with a trailing tri-state check/cross (true / false / unknown).
// Used only where "true/false" genuinely applies (trend flags) — never for
// plain readings like RSI or a breakout level, which render as text lines.
function CheckRow({ label, state }) {
  const Icon  = state === true ? Check : state === false ? X : Minus;
  const color = state === true ? GREEN : state === false ? RED : MUTED;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }}>
      <span style={{ color: '#e2e8f0', fontSize: 13.5 }}>{label}</span>
      <span style={{
        width: 17, height: 17, borderRadius: 5, flexShrink: 0,
        display: 'grid', placeContent: 'center',
        background: state === true ? 'rgba(34,197,94,0.16)' : state === false ? 'rgba(239,68,68,0.14)' : 'rgba(148,163,184,0.14)',
      }}>
        <Icon size={11} color={color} strokeWidth={3} />
      </span>
    </div>
  );
}

// Plain reading line — no pass/fail semantics (RSI value, breakout level, etc.)
function TextRow({ children }) {
  return (
    <div style={{ color: '#e2e8f0', fontSize: 13.5, padding: '2px 0' }}>{children}</div>
  );
}

function SectionLabel({ children }) {
  return (
    <div style={{ color: '#e2e8f0', fontSize: 14, fontWeight: 600, margin: '14px 0 5px' }}>
      {children}
    </div>
  );
}

export default function AdvancedSignalCard({ data, signal }) {
  const raw = data ?? signal;
  const [copied, setCopied] = useState(false);
  if (!raw) return null;

  const adv = raw.advanced;
  const action = raw.action ?? raw.decision ?? raw.signal ?? 'WAIT';
  const stock  = raw.stock  ?? raw.symbol   ?? 'Unknown';

  const isUp   = String(action).toUpperCase().includes('BUY');
  const isDown = String(action).toUpperCase().includes('SELL');
  const accent = isUp ? GREEN : isDown ? RED : AMBER;

  const riskColor = adv?.risk?.riskLevel === 'Low' ? GREEN
    : adv?.risk?.riskLevel === 'High' ? RED : AMBER;

  const rsi = adv?.momentum?.rsi;

  const summaryLines = [
    `${String(action).toUpperCase()} – ${stock}`,
    `Entry: ${fmt(raw.entry)}  SL: ${fmt(raw.stopLoss)}  Target: ${fmt(raw.target)}`,
    adv ? `RR ${adv.risk?.rrRatio ?? '—'}  Risk: ${adv.risk?.riskLevel ?? '—'}` : null,
    adv?.aiSummary ?? null,
  ].filter(Boolean).join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(summaryLines);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable — no-op */ }
  };

  return (
    <div style={{
      background: '#1e2128',
      border: '1px solid rgba(255,255,255,0.08)',
      borderRadius: 16, padding: 20,
      width: '100%', maxWidth: 420, boxSizing: 'border-box',
      fontFamily: 'inherit',
    }}>
      {/* Approach-to-close caution (parity with the beginner card) */}
      {typeof raw.closingCaution === 'string' && raw.closingCaution ? (
        <div style={{
          background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)',
          color: AMBER, borderRadius: 10, padding: '8px 10px',
          fontSize: 12, lineHeight: 1.45, marginBottom: 14,
        }}>
          {raw.closingCaution}
        </div>
      ) : null}

      {/* Action line — copy button rides on the right */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: accent, flexShrink: 0 }} />
        <span style={{ color: '#f1f5f9', fontSize: 15.5, fontWeight: 700 }}>
          {String(action).toUpperCase()} – {stock}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          title="Copy summary"
          style={{
            display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto',
            background: 'transparent', border: 'none', color: MUTED,
            fontSize: 13, cursor: 'pointer', padding: 0, flexShrink: 0,
          }}
        >
          <Copy size={14} /> {copied ? 'Copied' : ''}
        </button>
      </div>

      {/* Entry / SL / Target */}
      <div style={{ marginBottom: 4 }}>
        <TextRow>Entry: {fmt(raw.entry)}</TextRow>
        <TextRow>SL: {fmt(raw.stopLoss)}</TextRow>
        <TextRow>Target: {fmt(raw.target)}</TextRow>
      </div>

      {adv ? (
        <>
          <SectionLabel>Trend:</SectionLabel>
          <CheckRow
            label={`EMA20 > EMA50${adv.trend?.ema20 != null && adv.trend?.ema50 != null ? ` (${adv.trend.ema20.toFixed(1)} / ${adv.trend.ema50.toFixed(1)})` : ''}`}
            state={adv.trend?.ema20GtEma50}
          />
          <CheckRow label="Supertrend Bullish" state={adv.trend?.supertrendBullish} />

          <SectionLabel>Momentum:</SectionLabel>
          <TextRow>RSI: {rsi != null ? rsi : '—'}</TextRow>
          <TextRow>
            MACD {adv.momentum?.macdCrossover === 'bullish' ? 'Bullish Crossover'
              : adv.momentum?.macdCrossover === 'bearish' ? 'Bearish Crossover' : 'Crossover: —'}
          </TextRow>

          <SectionLabel>Volume:</SectionLabel>
          <TextRow>VWAP Support {adv.volume?.vwapSupport ? 'Active' : 'Inactive'}</TextRow>
          <TextRow>Volume Spike {adv.volume?.volumeSpike ? 'Detected' : 'Not Detected'}</TextRow>

          <SectionLabel>Structure:</SectionLabel>
          <TextRow>
            {adv.structure?.breakout ? 'Breakout above resistance' : 'No breakout — below resistance'}
            {adv.structure?.breakoutLevel != null ? ` ₹${adv.structure.breakoutLevel}` : ''}
          </TextRow>

          <SectionLabel>Risk:</SectionLabel>
          <TextRow>RR Ratio: 1:{adv.risk?.rrRatio != null ? adv.risk.rrRatio : '—'}</TextRow>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }}>
            <span style={{ color: '#e2e8f0', fontSize: 13.5 }}>Risk:</span>
            <span style={{ color: riskColor, fontSize: 13.5, fontWeight: 700 }}>
              {adv.risk?.riskLevel ?? '—'}
            </span>
            {adv.risk?.slDistancePct != null && (
              <span style={{ color: MUTED, fontSize: 12 }}>(SL distance {adv.risk.slDistancePct}%)</span>
            )}
          </div>

          {/* AI Summary — LLM-written but constrained server-side to these values only */}
          {adv.aiSummary ? (
            <>
              <SectionLabel>AI Summary:</SectionLabel>
              <div style={{ color: '#e2e8f0', fontSize: 13.5, lineHeight: 1.55 }}>{adv.aiSummary}</div>
            </>
          ) : null}
        </>
      ) : (
        <p style={{ color: MUTED, fontSize: 12.5, margin: '12px 0 0' }}>
          Advanced indicators unavailable for this symbol (insufficient candle data).
        </p>
      )}

      <div style={{ marginTop: 16, color: MUTED, fontSize: 10, lineHeight: 1.4 }}>
        Computed indicator states — not investment advice.
      </div>
    </div>
  );
}
