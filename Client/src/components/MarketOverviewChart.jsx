'use client';
import { useState, useEffect, useRef } from 'react';
import { useMarketData } from '@/context/MarketDataContext';
import { useTheme } from '@/context/ThemeContext';

const API_BASE   = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const TIMEFRAMES = ['1D', '1W', '1M', '3M', '1Y', '5Y'];

const BOTTOM_INDICES = [
  { key: 'SENSEX',     label: 'SENSEX'     },
  { key: 'NIFTY BANK', label: 'NIFTY BANK' },
  { key: 'MIDCAP 100', label: 'MIDCAP 100' },
];

// Today's calendar date in IST, regardless of the viewer's own timezone.
function istToday() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];
}

// '2026-08-07' → '7 Aug'
function fmtSession(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${d} ${MONTHS[m - 1]}`;
}

export default function MarketOverviewChart() {
  const { indices, connected, isLive, dataAsOf, feedState } = useMarketData();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [timeframe, setTimeframe] = useState('1D');
  const [chartType, setChartType] = useState('Line');
  const [candles,   setCandles]   = useState([]);
  const [loading,   setLoading]   = useState(false);
  const [session,   setSession]   = useState(null);   // 'YYYY-MM-DD' the candles belong to
  const abortRef = useRef(null);

  const col = {
    bg:          isDark ? '#0f172a'                   : '#ffffff',
    border:      isDark ? 'rgba(255,255,255,0.06)'    : 'rgba(0,0,0,0.08)',
    heading:     isDark ? '#f1f5f9'                   : '#0f172a',
    muted:       isDark ? '#64748b'                   : '#64748b',
    controlBg:   isDark ? 'rgba(255,255,255,0.06)'    : 'rgba(0,0,0,0.06)',
    activeBtn:   isDark ? '#1e293b'                   : '#e2e8f0',
    activeBtnTx: isDark ? '#f1f5f9'                   : '#0f172a',
    cardBg:      isDark ? 'rgba(255,255,255,0.04)'    : 'rgba(0,0,0,0.04)',
    cardBorder:  isDark ? 'rgba(255,255,255,0.06)'    : 'rgba(0,0,0,0.08)',
    price:       isDark ? '#f1f5f9'                   : '#0f172a',
    gridLine:    isDark ? 'rgba(255,255,255,0.04)'    : 'rgba(0,0,0,0.07)',
  };

  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setCandles([]);
    setSession(null);
    fetch(`${API_BASE}/api/market/ohlc?symbol=NIFTY%2050&timeframe=${timeframe}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((data) => {
        setSession(data?.sessionDate ?? null);
        if (data?.candles?.length > 1) {
          // Server returns time in MILLISECONDS — convert to UNIX seconds for
          // lightweight-charts. Keep the time field (chart axis needs it).
          setCandles(data.candles.map((c) => ({
            time:  Math.floor(c.time / 1000),
            open:  c.open,
            high:  c.high,
            low:   c.low,
            close: c.close,
          })));
        } else {
          setCandles([]);   // honest empty state — never sample data
        }
      })
      .catch(() => { /* aborted or failed — keep empty state */ })
      .finally(() => setLoading(false));

    return () => ctrl.abort();
  }, [timeframe]);

  // Intraday timeframes show HH:MM on the axis; daily show date only.
  const intraday = timeframe === '1D' || timeframe === '1W';

  const nifty = indices?.['NIFTY 50'];
  const isUp  = (nifty?.change ?? 0) >= 0;

  return (
    <div style={{
      background: col.bg,
      borderRadius: '16px',
      padding: '24px',
      border: `1px solid ${col.border}`,
    }}>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: col.heading }}>Market Overview</h2>
            {isLive === false
              ? (
                <span style={{ fontSize: '12px', color: '#f59e0b' }}>
                  {`● Closed${dataAsOf ? ` · as of ${dataAsOf}` : ''}`}
                </span>
              ) : feedState === 'offline'
              ? (
                <span style={{ fontSize: '12px', color: '#ef4444' }}>● Feed offline</span>
              ) : (
                <span style={{ fontSize: '12px', color: connected && feedState === 'live' ? '#22c55e' : col.muted }}>
                  {connected && feedState === 'live' ? '● Live' : '● Connecting...'}
                </span>
              )
            }
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '12px', color: col.muted }}>
            Live index action, trend direction, and short-term movement.
          </p>
        </div>

        {/* Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Line | Candle toggle */}
          <div style={{ display: 'flex', background: col.controlBg, borderRadius: '8px', padding: '2px' }}>
            {['Line', 'Candle'].map(t => (
              <button key={t} onClick={() => setChartType(t)} style={{
                padding: '5px 14px', borderRadius: '6px', border: 'none',
                background: chartType === t ? col.activeBtn : 'transparent',
                color: chartType === t ? col.activeBtnTx : col.muted,
                fontSize: '12px', fontWeight: chartType === t ? 600 : 400, cursor: 'pointer',
              }}>{t}</button>
            ))}
          </div>

          {/* Timeframe buttons */}
          <div style={{ display: 'flex', gap: '4px' }}>
            {TIMEFRAMES.map(tf => (
              <button key={tf} onClick={() => setTimeframe(tf)} style={{
                padding: '5px 10px', borderRadius: '20px', border: 'none',
                background: timeframe === tf ? '#22c55e' : col.controlBg,
                color: timeframe === tf ? '#fff' : col.muted,
                fontSize: '12px', fontWeight: timeframe === tf ? 600 : 400, cursor: 'pointer',
              }}>{tf}</button>
            ))}
          </div>
        </div>
      </div>

      {/* NIFTY 50 price — above chart */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '16px', marginBottom: '16px' }}>
        <div>
          <p style={{ margin: '0 0 2px', fontSize: '11px', fontWeight: 700, color: col.muted, letterSpacing: '0.08em' }}>
            NIFTY 50
          </p>
          <p style={{ margin: 0, fontSize: '28px', fontWeight: 800, color: col.price, lineHeight: 1.1 }}>
            {nifty?.ltp != null
              ? Number(nifty.ltp).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              : '—'}
          </p>
        </div>
        <p style={{ margin: 0, fontSize: '14px', fontWeight: 500, color: isUp ? '#22c55e' : '#ef4444' }}>
          {nifty?.change != null
            ? `${isUp ? '+' : ''}${Number(nifty.change).toFixed(2)} (${Number(nifty.changePct ?? 0).toFixed(2)}%)`
            : '—'}
        </p>
        {/* The chart falls back to the last traded session when the market is
            closed — name that date so it never reads as today's action. */}
        {session && session !== istToday() && (
          <p style={{ margin: 0, fontSize: '12px', color: col.muted }}>
            Session · {fmtSession(session)}
          </p>
        )}
      </div>

      {/* Chart — full width */}
      <div style={{ width: '100%', height: '320px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {loading ? (
          <span style={{ color: col.muted, fontSize: '13px' }}>Loading chart…</span>
        ) : candles.length > 1 ? (
          <ChartCanvas candles={candles} chartType={chartType} isDark={isDark} intraday={intraday} />
        ) : (
          <span style={{ color: col.muted, fontSize: '13px' }}>No chart data</span>
        )}
      </div>

      {/* Bottom index cards */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginTop: '20px' }}>
        {BOTTOM_INDICES.map(({ key, label }) => {
          const idx = indices?.[key];
          const up  = (idx?.changePct ?? 0) >= 0;
          return (
            <div key={key} style={{
              background: col.cardBg,
              borderRadius: '10px',
              padding: '14px',
              border: `1px solid ${col.cardBorder}`,
            }}>
              <p style={{ margin: '0 0 4px', fontSize: '10px', fontWeight: 700, color: col.muted, letterSpacing: '0.08em' }}>{label}</p>
              <p style={{ margin: '0 0 2px', fontSize: '20px', fontWeight: 700, color: col.price }}>
                {idx?.ltp != null
                  ? Number(idx.ltp).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                  : '—'}
              </p>
              <p style={{ margin: 0, fontSize: '12px', color: up ? '#22c55e' : '#ef4444' }}>
                {idx?.changePct != null
                  ? `${up ? '+' : ''}${Number(idx.change ?? 0).toFixed(2)} (${Number(idx.changePct).toFixed(2)}%)`
                  : '—'}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── ChartCanvas — real lightweight-charts renderer ──────────────────
 * Chart options (layout/grid/crosshair/scales) match MarketChart.jsx.
 * The chart is created once per (theme, intraday) and torn down on
 * change; only the SERIES is recreated when chartType flips, so a
 * Line↔Candle toggle doesn't rebuild the whole chart.
 */
function ChartCanvas({ candles, chartType, isDark, intraday }) {
  const containerRef = useRef(null);
  const chartRef     = useRef(null);
  const seriesRef    = useRef(null);
  const modRef       = useRef(null);   // cached lightweight-charts module

  // Create / re-create the chart when theme or intraday axis mode changes.
  useEffect(() => {
    if (!containerRef.current) return;
    let disposed = false;
    let ro;

    (async () => {
      const mod = await import('lightweight-charts');
      if (disposed || !containerRef.current) return;
      modRef.current = mod;
      const { createChart, ColorType, LineStyle } = mod;

      const bg        = isDark ? '#0d1117' : '#ffffff';
      const textColor = isDark ? '#8B95A5' : '#64748b';
      const gridColor = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';

      const chart = createChart(containerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: bg },
          textColor,
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: gridColor, style: LineStyle.Dotted },
          horzLines: { color: gridColor, style: LineStyle.Dotted },
        },
        crosshair: {
          vertLine: { color: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)', width: 1 },
          horzLine: { color: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)', width: 1 },
        },
        rightPriceScale: {
          borderColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
          textColor,
        },
        timeScale: {
          borderColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
          textColor,
          timeVisible:    intraday,   // HH:MM for 1D/1W, date-only otherwise
          secondsVisible: false,
        },
        handleScroll: true,
        handleScale:  true,
        width:  containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
      });
      chartRef.current = chart;

      buildSeries();   // initial series for the current chartType

      ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      });
      ro.observe(containerRef.current);
    })();

    return () => {
      disposed = true;
      if (ro) ro.disconnect();
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        seriesRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDark, intraday]);

  // Recreate ONLY the series when chartType flips (chart is reused).
  useEffect(() => {
    if (!chartRef.current || !modRef.current) return;
    if (seriesRef.current) {
      try { chartRef.current.removeSeries(seriesRef.current); } catch { /* already gone */ }
      seriesRef.current = null;
    }
    buildSeries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType]);

  // Push fresh data whenever candles change, preserving the current series.
  useEffect(() => {
    if (!chartRef.current || !modRef.current) return;
    if (seriesRef.current) {
      try { chartRef.current.removeSeries(seriesRef.current); } catch { /* already gone */ }
      seriesRef.current = null;
    }
    buildSeries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles]);

  function buildSeries() {
    const chart = chartRef.current;
    const mod   = modRef.current;
    if (!chart || !mod || !candles || candles.length < 2) return;
    const { CandlestickSeries, AreaSeries } = mod;

    const upColor   = isDark ? '#22c55e' : '#16a34a';
    const downColor = '#ef4444';

    if (chartType === 'Candle') {
      const series = chart.addSeries(CandlestickSeries, {
        upColor, downColor,
        borderUpColor: upColor, borderDownColor: downColor,
        wickUpColor: upColor,   wickDownColor: downColor,
      });
      series.setData(candles.map((c) => ({
        time: c.time, open: c.open, high: c.high, low: c.low, close: c.close,
      })));
      seriesRef.current = series;
    } else {
      const series = chart.addSeries(AreaSeries, {
        lineColor:   upColor,
        topColor:    isDark ? 'rgba(34,197,94,0.25)' : 'rgba(22,163,74,0.20)',
        bottomColor: isDark ? 'rgba(34,197,94,0)'    : 'rgba(22,163,74,0)',
        lineWidth: 2,
        priceLineVisible: false,
      });
      series.setData(candles.map((c) => ({ time: c.time, value: c.close })));
      seriesRef.current = series;
    }
    chart.timeScale().fitContent();
  }

  return <div ref={containerRef} style={{ width: '100%', height: '100%', minHeight: '320px' }} />;
}
