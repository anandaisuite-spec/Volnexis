'use client';

import { useState, useEffect, useCallback } from 'react';

export default function PositionTracker() {
  const [openTrades,   setOpenTrades]   = useState([]);
  const [closedTrades, setClosedTrades] = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [showForm,     setShowForm]     = useState(false);
  const [activeTab,    setActiveTab]    = useState('open');
  const [form,         setForm]         = useState({
    symbol: '', tradeType: 'LONG', entryPrice: '', quantity: '', stopLoss: '', target: '',
  });

  const fetchTrades = useCallback(async () => {
    try {
      const [openRes, closedRes] = await Promise.all([
        fetch('/api/trades/open'),
        fetch('/api/trades/closed'),
      ]);
      if (openRes.ok) {
        const openJson = await openRes.json();
        if (openJson.success) setOpenTrades(openJson.data);
      }
      if (closedRes.ok) {
        const closedJson = await closedRes.json();
        if (closedJson.success) setClosedTrades(closedJson.data);
      }
    } catch (err) {
      console.error('[PositionTracker] fetch failed:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrades();
    const interval = setInterval(fetchTrades, 10_000);
    return () => clearInterval(interval);
  }, [fetchTrades]);

  const handleOpenTrade = async () => {
    if (!form.symbol || !form.entryPrice || !form.quantity) return;
    try {
      // Tag the trade with the signed-in uid so the profile page's
      // Trading Overview can aggregate this user's trades.
      const uid = (() => {
        try { return JSON.parse(localStorage.getItem('volnexis_user'))?.uid ?? null; } catch { return null; }
      })();
      const res = await fetch('/api/trades', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ ...form, ...(uid ? { userId: uid } : {}) }),
      });
      if (!res.ok) { console.error('[PositionTracker] open trade HTTP', res.status); return; }
      const json = await res.json();
      if (json.success) {
        setShowForm(false);
        setForm({ symbol: '', tradeType: 'LONG', entryPrice: '', quantity: '', stopLoss: '', target: '' });
        fetchTrades();
      }
    } catch (err) {
      console.error('[PositionTracker] open trade failed:', err);
    }
  };

  const handleCloseTrade = async (id) => {
    const exitPrice = prompt('Enter exit price:');
    if (!exitPrice) return;
    try {
      const res = await fetch(`/api/trades/${id}/close`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ exitPrice }),
      });
      if (!res.ok) { console.error('[PositionTracker] close trade HTTP', res.status); return; }
      const json = await res.json();
      if (json.success) fetchTrades();
    } catch (err) {
      console.error('[PositionTracker] close trade failed:', err);
    }
  };

  const totalPnl = closedTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);

  const s = {
    panel: {
      width: '260px',
      minWidth: '260px',
      background: '#0d1117',
      borderLeft: '1px solid #1e293b',
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      fontFamily: 'system-ui, sans-serif',
      flexShrink: 0,
    },
    header: {
      padding: '12px 14px',
      borderBottom: '1px solid #1e293b',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexShrink: 0,
    },
    headerTitle: { fontSize: '13px', fontWeight: 700, color: '#f0f6fc' },
    addBtn: {
      background: '#0ea5e9', border: 'none', borderRadius: '6px',
      padding: '4px 10px', fontSize: '11px', fontWeight: 600,
      color: 'white', cursor: 'pointer',
    },
    tabs: {
      display: 'flex', borderBottom: '1px solid #1e293b', flexShrink: 0,
    },
    tab: (active) => ({
      flex: 1, padding: '8px', fontSize: '11px', fontWeight: 600,
      background: 'none', border: 'none', cursor: 'pointer',
      color: active ? '#0ea5e9' : '#475569',
      borderBottom: active ? '2px solid #0ea5e9' : '2px solid transparent',
    }),
    body: { flex: 1, overflowY: 'auto', padding: '8px' },
    tradeCard: (pnl) => ({
      background: '#161b22',
      border: `1px solid ${pnl > 0 ? '#14532d' : pnl < 0 ? '#450a0a' : '#30363d'}`,
      borderRadius: '8px',
      padding: '10px 12px',
      marginBottom: '8px',
    }),
    tradeRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' },
    symbol: { fontSize: '13px', fontWeight: 700, color: '#f0f6fc' },
    typeBadge: (type) => ({
      fontSize: '10px', fontWeight: 600, padding: '1px 6px', borderRadius: '4px',
      background: type === 'LONG' ? '#14532d' : '#450a0a',
      color: type === 'LONG' ? '#22c55e' : '#ef4444',
    }),
    pnlText: (pnl) => ({
      fontSize: '13px', fontWeight: 700,
      color: pnl > 0 ? '#22c55e' : pnl < 0 ? '#ef4444' : '#94a3b8',
    }),
    meta: { fontSize: '11px', color: '#475569', marginBottom: '2px' },
    closeBtn: {
      width: '100%', marginTop: '6px', padding: '4px',
      background: '#1e293b', border: '1px solid #30363d',
      borderRadius: '5px', fontSize: '11px', color: '#94a3b8',
      cursor: 'pointer',
    },
    emptyState: {
      textAlign: 'center', color: '#334155', fontSize: '12px',
      padding: '24px 12px',
    },
    pnlBar: {
      padding: '8px 14px', borderTop: '1px solid #1e293b',
      display: 'flex', justifyContent: 'space-between',
      alignItems: 'center', flexShrink: 0,
    },
    input: {
      width: '100%', background: '#1e293b', border: '1px solid #30363d',
      borderRadius: '6px', padding: '6px 8px', fontSize: '12px',
      color: '#f0f6fc', outline: 'none', marginBottom: '6px',
      boxSizing: 'border-box',
    },
    select: {
      width: '100%', background: '#1e293b', border: '1px solid #30363d',
      borderRadius: '6px', padding: '6px 8px', fontSize: '12px',
      color: '#f0f6fc', outline: 'none', marginBottom: '6px',
      boxSizing: 'border-box',
    },
    submitBtn: {
      width: '100%', background: '#0ea5e9', border: 'none',
      borderRadius: '6px', padding: '7px', fontSize: '12px',
      fontWeight: 600, color: 'white', cursor: 'pointer', marginTop: '2px',
    },
  };

  return (
    <div style={s.panel}>

      {/* Header */}
      <div style={s.header}>
        <span style={s.headerTitle}>📊 Positions</span>
        <button style={s.addBtn} onClick={() => setShowForm((v) => !v)}>
          {showForm ? '✕ Cancel' : '+ Trade'}
        </button>
      </div>

      {/* New trade form */}
      {showForm && (
        <div style={{ padding: '10px 12px', borderBottom: '1px solid #1e293b', flexShrink: 0 }}>
          <input style={s.input} placeholder="Symbol (e.g. RELIANCE)"
            value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value.toUpperCase() })} />
          <select style={s.select} value={form.tradeType}
            onChange={(e) => setForm({ ...form, tradeType: e.target.value })}>
            <option value="LONG">📈 LONG (profit when price rises)</option>
            <option value="SHORT">📉 SHORT (profit when price falls)</option>
          </select>
          <input style={s.input} placeholder="Entry Price ₹" type="number"
            value={form.entryPrice} onChange={(e) => setForm({ ...form, entryPrice: e.target.value })} />
          <input style={s.input} placeholder="Quantity" type="number"
            value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          <input style={s.input} placeholder="Stop Loss ₹ (optional)" type="number"
            value={form.stopLoss} onChange={(e) => setForm({ ...form, stopLoss: e.target.value })} />
          <input style={s.input} placeholder="Target ₹ (optional)" type="number"
            value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} />
          <button style={s.submitBtn} onClick={handleOpenTrade}>Open Trade</button>
        </div>
      )}

      {/* Tabs */}
      <div style={s.tabs}>
        <button style={s.tab(activeTab === 'open')}   onClick={() => setActiveTab('open')}>
          Open ({openTrades.length})
        </button>
        <button style={s.tab(activeTab === 'closed')} onClick={() => setActiveTab('closed')}>
          Closed ({closedTrades.length})
        </button>
      </div>

      {/* Trade list */}
      <div style={s.body}>
        {loading ? (
          <div style={s.emptyState}>Loading...</div>
        ) : activeTab === 'open' ? (
          openTrades.length === 0 ? (
            <div style={s.emptyState}>No open positions.<br/>Click + Trade to start.</div>
          ) : (
            openTrades.map((trade) => (
              <div key={trade._id} style={s.tradeCard(0)}>
                <div style={s.tradeRow}>
                  <span style={s.symbol}>{trade.symbol}</span>
                  <span style={s.typeBadge(trade.tradeType)}>{trade.tradeType}</span>
                </div>
                <div style={s.meta}>Entry: ₹{trade.entryPrice} × {trade.quantity}</div>
                {trade.stopLoss && <div style={s.meta}>SL: ₹{trade.stopLoss}</div>}
                {trade.target   && <div style={s.meta}>Target: ₹{trade.target}</div>}
                <div style={s.meta}>
                  {new Date(trade.entryTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
                </div>
                <button style={s.closeBtn} onClick={() => handleCloseTrade(trade._id)}>
                  Close Position
                </button>
              </div>
            ))
          )
        ) : (
          closedTrades.length === 0 ? (
            <div style={s.emptyState}>No closed trades today.</div>
          ) : (
            closedTrades.map((trade) => (
              <div key={trade._id} style={s.tradeCard(trade.pnl)}>
                <div style={s.tradeRow}>
                  <span style={s.symbol}>{trade.symbol}</span>
                  <span style={s.pnlText(trade.pnl)}>
                    {trade.pnl >= 0 ? '+' : ''}₹{trade.pnl}
                  </span>
                </div>
                <div style={s.typeBadge(trade.tradeType)}>{trade.tradeType}</div>
                <div style={{ ...s.meta, marginTop: '4px' }}>
                  Entry ₹{trade.entryPrice} → Exit ₹{trade.exitPrice}
                </div>
                <div style={s.meta}>Qty: {trade.quantity}</div>
              </div>
            ))
          )
        )}
      </div>

      {/* Today's P&L bar */}
      <div style={s.pnlBar}>
        <span style={{ fontSize: '11px', color: '#475569' }}>Today's P&L</span>
        <span style={{ fontSize: '14px', fontWeight: 700, color: totalPnl >= 0 ? '#22c55e' : '#ef4444' }}>
          {totalPnl >= 0 ? '+' : ''}₹{totalPnl.toFixed(2)}
        </span>
      </div>

    </div>
  );
}
