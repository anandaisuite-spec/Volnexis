'use client';
import { useState, useEffect } from 'react';
import { useTheme } from '@/context/ThemeContext';
import Footer from '@/components/Footer';
import SectorPulse, { SECTOR_DISPLAY_NAME } from '@/components/SectorPulse';

const FALLBACK_STOCKS = [
  { rank: 1, symbol: 'RELIANCE', name: 'Reliance Industries', price: null, change: null, up: null },
  { rank: 2, symbol: 'TMPV',     name: 'Tata Motors PV',      price: null, change: null, up: null },
  { rank: 3, symbol: 'ETERNAL',  name: 'Eternal',             price: null, change: null, up: null },
  { rank: 4, symbol: 'PAYTM',    name: 'Paytm',               price: null, change: null, up: null },
  { rank: 5, symbol: 'INFY',     name: 'Infosys',             price: null, change: null, up: null },
];


function UpcomingEvents({ isDark, borderColor, green }) {
  const [events,  setEvents]  = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('http://localhost:3001/api/news/events')
      .then(r => r.json())
      .then(d => { setEvents(d.events ?? []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const impactColor = i => i === 'high' ? '#ef4444' : '#f59e0b';
  const textMuted   = isDark ? '#8B95A5' : '#64748b';
  const textMain    = isDark ? '#f1f5f9' : '#0f172a';

  return (
    <>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px' }}>
        <h3 style={{ fontSize:'13px', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', margin:0 }}>Upcoming Events</h3>
        {/* Inert — no calendar page exists in the app yet */}
        <span title="Calendar page coming soon" style={{ color:textMuted, fontSize:'12px', fontWeight:600, opacity:0.6, cursor:'default' }}>View Calendar →</span>
      </div>

      {loading && <p style={{ color:textMuted, fontSize:'13px', margin:0 }}>Loading events…</p>}

      {!loading && events.length === 0 && (
        <p style={{ color:textMuted, fontSize:'13px', margin:0 }}>No upcoming events.</p>
      )}

      {events.map((e, i) => (
        <div key={i} style={{ display:'flex', alignItems:'flex-start', gap:'12px', padding:'10px 0', borderBottom: i < events.length - 1 ? `1px solid ${borderColor}` : 'none' }}>
          <span style={{ fontSize:'16px', flexShrink:0 }}>📅</span>
          <div style={{ flex:1 }}>
            <div style={{ display:'flex', justifyContent:'space-between', gap:8 }}>
              <span style={{ fontWeight:600, fontSize:'13px', color:textMain, lineHeight:1.3 }}>{e.name}</span>
              <span style={{ fontWeight:700, fontSize:'12px', color:green, whiteSpace:'nowrap', flexShrink:0 }}>{e.daysAway}</span>
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:8, marginTop:4 }}>
              <span style={{ fontSize:'12px', color:textMuted }}>{e.date}</span>
              {e.impact && (
                <span style={{ fontSize:'10px', fontWeight:700, color:impactColor(e.impact), textTransform:'uppercase', letterSpacing:'0.04em' }}>
                  ● {e.impact}
                </span>
              )}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

const tabs = ['All News', 'Market', 'Stocks', 'Global', 'Economy', 'Earnings', 'Crypto', 'Commodities'];

// Compact Indian-style volume formatting for the Most Active pills.
function fmtVolume(v) {
  if (v == null) return '';
  if (v >= 1e7) return `${(v / 1e7).toFixed(1)}Cr`;
  if (v >= 1e5) return `${(v / 1e5).toFixed(1)}L`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return String(v);
}

const FALLBACK_BREAKING = [
  'Markets update — check back soon · live',
  'BSE Sensex tracking global cues · live',
  'NSE NIFTY50 intraday update · live',
  'RBI policy watch continues · live',
  'FII/DII activity in focus · live',
];

// Derive a sentiment + emoji from article title/description
function deriveSentiment(title = '', desc = '') {
  const text = (title + ' ' + desc).toLowerCase();
  const bullish = ['surge', 'jump', 'rise', 'gain', 'high', 'rally', 'beat', 'profit', 'growth', 'bullish', 'strong', 'record', 'up'];
  const bearish  = ['fall', 'drop', 'decline', 'loss', 'weak', 'crash', 'sell', 'bearish', 'down', 'cut', 'miss', 'concern', 'worry'];
  const b = bullish.filter(w => text.includes(w)).length;
  const r = bearish.filter(w => text.includes(w)).length;
  if (b > r) return { sentiment: 'Bullish', up: true };
  if (r > b) return { sentiment: 'Bearish', up: false };
  return { sentiment: 'Neutral', up: null };
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Math.round((Date.now() - new Date(dateStr).getTime()) / 60_000);
  if (diff < 1)  return 'Just now';
  if (diff < 60) return `${diff} Min Ago`;
  const h = Math.round(diff / 60);
  if (h < 24)    return `${h}h Ago`;
  return `${Math.round(h / 24)}d Ago`;
}

// Derive category badge from source/title
function deriveCategory(title = '', source = '') {
  const text = (title + ' ' + source).toLowerCase();
  if (text.includes('crypto') || text.includes('bitcoin') || text.includes('ethereum')) return { label: 'CRYPTO',     catBg: '#fef3c7', catColor: '#d97706' };
  if (text.includes('gold') || text.includes('crude') || text.includes('commodit'))     return { label: 'COMMODITIES',catBg: '#fee2e2', catColor: '#dc2626' };
  if (text.includes('global') || text.includes('us ') || text.includes('fed ') || text.includes('world')) return { label: 'GLOBAL', catBg: '#dbeafe', catColor: '#2563eb' };
  if (text.includes('gdp') || text.includes('rbi') || text.includes('economy') || text.includes('inflation')) return { label: 'ECONOMY', catBg: '#fef9c3', catColor: '#92400e' };
  if (text.includes('result') || text.includes('earning') || text.includes('profit') || text.includes('revenue')) return { label: 'EARNINGS', catBg: '#d1fae5', catColor: '#065f46' };
  if (text.includes('nifty') || text.includes('sensex') || text.includes('bse') || text.includes('nse'))  return { label: 'MARKET',  catBg: '#dbeafe', catColor: '#2563eb' };
  return { label: 'STOCKS', catBg: '#ede9fe', catColor: '#7c3aed' };
}

const CARD_GRADIENTS = [
  'linear-gradient(135deg, #1a4731, #0d2b1e)',
  'linear-gradient(135deg, #1e3a5f, #0f2040)',
  'linear-gradient(135deg, #1e3a8a, #172554)',
  'linear-gradient(135deg, #78350f, #451a03)',
  'linear-gradient(135deg, #1e40af, #1e3a8a)',
  'linear-gradient(135deg, #292524, #1c1917)',
  'linear-gradient(135deg, #3b0764, #1e1b4b)',
  'linear-gradient(135deg, #064e3b, #022c22)',
  'linear-gradient(135deg, #7f1d1d, #450a0a)',
];

export default function MarketNews() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [activeTab,       setActiveTab]       = useState('All News');
  const [articles,        setArticles]        = useState([]);
  const [breaking,        setBreaking]        = useState(FALLBACK_BREAKING);
  const [featured,        setFeatured]        = useState(null);
  const [loading,         setLoading]         = useState(true);
  const [page,            setPage]            = useState(1);
  const [hasMore,         setHasMore]         = useState(true);
  const [loadingMore,     setLoadingMore]     = useState(false);
  const [trendingStocks,  setTrendingStocks]  = useState(FALLBACK_STOCKS);
  const [stocksLive,      setStocksLive]      = useState(false);
  const [fng,             setFng]             = useState({ score: null, zone: null, articles: [], updatedAt: null });
  const [mostActive,      setMostActive]      = useState(null);   // null = loading, [] = no data
  const [breadth,         setBreadth]         = useState(null);   // sector-breadth payload for AI insights

  const green      = isDark ? '#22c55e' : '#16a34a';
  const red        = '#ef4444';
  const textMuted  = isDark ? '#8B95A5' : '#64748b';
  const borderColor= isDark ? '#1F2937' : '#e5e7eb';
  const cardStyle  = {
    background:  isDark ? '#0B0F1A' : '#ffffff',
    border:      `1px solid ${borderColor}`,
    borderRadius:'24px',
    boxShadow:   isDark ? 'none' : '0 4px 16px rgba(15,23,42,.05)',
  };

  // Fetch breaking news once on mount
  useEffect(() => {
    fetch('/api/news/breaking')
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (j?.success && j.data.length) setBreaking(j.data); })
      .catch(() => {});
  }, []);

  // Fetch live trending stocks every 30s
  useEffect(() => {
    function fetchTrendingStocks() {
      fetch('/api/news/trending-stocks')
        .then(r => r.ok ? r.json() : null)
        .then(j => {
          if (!j?.success) return;
          setStocksLive(j.live);
          setTrendingStocks(
            j.data.map((s, i) => ({ rank: i + 1, symbol: s.symbol, name: s.name, price: s.price, change: s.change, up: s.up })),
          );
        })
        .catch(() => {});
    }
    fetchTrendingStocks();
    const id = setInterval(fetchTrendingStocks, 30_000);
    return () => clearInterval(id);
  }, []);

  // Fetch Fear & Greed once on mount — backend caches for 30 min
  useEffect(() => {
    fetch('/api/news/fear-greed')
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (j?.success && j.data) setFng(j.data); })
      .catch(() => {});
  }, []);

  // Most Active by real volume — refresh every 60s
  useEffect(() => {
    function fetchMostActive() {
      fetch('/api/news/most-active')
        .then(r => r.ok ? r.json() : null)
        .then(j => { if (j?.success) setMostActive(j.data); else setMostActive([]); })
        .catch(() => setMostActive([]));
    }
    fetchMostActive();
    const id = setInterval(fetchMostActive, 60_000);
    return () => clearInterval(id);
  }, []);

  // Sector breadth for the AI Market Insights bullets — refresh every 60s
  useEffect(() => {
    function fetchBreadth() {
      fetch('/api/market/sector-breadth')
        .then(r => r.ok ? r.json() : null)
        .then(d => { if (Array.isArray(d?.sectors)) setBreadth(d); })
        .catch(() => {});
    }
    fetchBreadth();
    const id = setInterval(fetchBreadth, 60_000);
    return () => clearInterval(id);
  }, []);

  // Real, factual, non-predictive insight bullets from live data.
  // Fewer than 3 render honestly when data is thin — never padded.
  const insightBullets = (() => {
    const bullets = [];
    const sectors = breadth?.sectors ?? [];
    const secName = (s) => SECTOR_DISPLAY_NAME[s.name] ?? s.name;

    const gainers = sectors.filter(s => s.changePct != null && s.changePct > 0);
    if (gainers.length >= 2) {
      bullets.push({ emoji:'📈', bg:'#dcfce7', text:`${secName(gainers[0])} and ${secName(gainers[1])} showing the strongest gains today.` });
    } else if (gainers.length === 1) {
      bullets.push({ emoji:'📈', bg:'#dcfce7', text:`${secName(gainers[0])} is the only sector in the green today.` });
    }

    const losers = sectors.filter(s => s.changePct != null && s.changePct < 0);
    if (losers.length > 0) {
      const weakest = losers[losers.length - 1];   // sectors arrive sorted by changePct desc
      bullets.push({ emoji:'⚠️', bg:'#fef9c3', text:`${secName(weakest)} is the weakest performer today.` });
    }

    if (fng.score != null) {
      bullets.push({ emoji:'📊', bg:'#dbeafe', text:`Market sentiment is ${fng.zone} (score ${fng.score}/100) based on today's headlines.` });
    }
    return bullets;
  })();


  // Fetch articles on tab change (reset page)
  useEffect(() => {
    setLoading(true);
    setPage(1);
    setArticles([]);
    setHasMore(true);
    fetchArticles(activeTab, 1, true);
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchArticles(tab, pg, replace = false) {
    try {
      const res  = await fetch(`/api/news?tab=${encodeURIComponent(tab)}&page=${pg}&pageSize=9`);
      if (!res.ok) throw new Error('non-ok');
      const json = await res.json();
      if (!json.success) throw new Error(json.message);

      const shaped = json.data;
      if (replace) {
        setArticles(shaped);
        setFeatured(shaped[0] || null);
      } else {
        setArticles(prev => [...prev, ...shaped]);
      }
      setHasMore(shaped.length === 9);
    } catch {
      // silently keep existing/fallback data
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  function loadMore() {
    const next = page + 1;
    setPage(next);
    setLoadingMore(true);
    fetchArticles(activeTab, next, false);
  }

  const displayArticles = articles.slice(featured ? 1 : 0); // first article used as featured

  return (
    <div style={{ background: isDark ? '#0B0E14' : '#f4f7fb', minHeight: '100vh', paddingTop: '80px' }}>
      <style>{`
        @keyframes ticker-scroll { 0% { transform: translateX(0) } 100% { transform: translateX(-50%) } }
        @media (max-width: 1024px) {
          .mn-layout { grid-template-columns: 1fr !important; }
          .mn-featured { grid-template-columns: 1fr !important; }
          .mn-featured-img { min-height: 180px !important; }
          .mn-news-grid { grid-template-columns: repeat(2, 1fr) !important; }
          .mn-bottom-grid { grid-template-columns: 1fr !important; }
          .mn-sidebar { position: static !important; top: auto !important; }
        }
        @media (max-width: 640px) {
          .mn-news-grid { grid-template-columns: 1fr !important; }
          .mn-tabs { overflow-x: auto; }
        }
      `}</style>

      {/* BREAKING NEWS BAR */}
      <div style={{
        position: 'relative', overflow: 'hidden', padding: '12px 0', width: '100%',
        background: isDark
          ? 'linear-gradient(135deg, rgba(180,20,20,0.55) 0%, rgba(220,40,40,0.42) 50%, rgba(180,20,20,0.55) 100%)'
          : 'linear-gradient(135deg, rgba(239,68,68,0.82) 0%, rgba(255,90,90,0.70) 50%, rgba(239,68,68,0.82) 100%)',
        backdropFilter: 'blur(20px) saturate(160%)',
        WebkitBackdropFilter: 'blur(20px) saturate(160%)',
        borderTop:    `1px solid ${isDark ? 'rgba(255,120,120,0.18)' : 'rgba(255,255,255,0.45)'}`,
        borderBottom: `1px solid ${isDark ? 'rgba(180,20,20,0.35)'  : 'rgba(200,40,40,0.20)'}`,
        boxShadow: isDark
          ? 'inset 0 1px 0 rgba(255,180,180,0.08), 0 8px 32px rgba(180,0,0,0.35)'
          : 'inset 0 1px 0 rgba(255,255,255,0.50), 0 8px 28px rgba(239,68,68,0.22)',
      }}>
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
          {[['20%','180px','90px','rgba(255,100,100,0.22)','28px'], ['55%','160px','80px','rgba(255,60,60,0.18)','24px']].map(([l,w,h,bg,bl],i) => (
            <div key={i} style={{ position:'absolute', top:'-30px', left:l, width:w, height:h, borderRadius:'50%', background:bg, filter:`blur(${bl})` }} />
          ))}
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:'16px', paddingLeft:'24px', position:'relative', zIndex:1 }}>
          <span style={{
            flexShrink:0, background: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.30)',
            backdropFilter:'blur(12px)', WebkitBackdropFilter:'blur(12px)',
            border:`1px solid ${isDark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.55)'}`,
            color:'#fff', fontWeight:800, fontSize:'12px', letterSpacing:'0.08em',
            padding:'5px 14px', borderRadius:'999px', boxShadow:'inset 0 1px 0 rgba(255,255,255,0.20)', whiteSpace:'nowrap',
          }}>BREAKING NEWS ⚡</span>
          <div style={{ width:'1px', height:'20px', background:'rgba(255,255,255,0.25)', flexShrink:0 }} />
          <div style={{ overflow:'hidden', flex:1 }}>
            <div style={{ display:'flex', width:'max-content', animation:'ticker-scroll 30s linear infinite' }}>
              {[...breaking, ...breaking].map((item, i) => (
                <span key={i} style={{ color:'rgba(255,255,255,0.93)', fontSize:'13px', fontWeight:500, whiteSpace:'nowrap', padding:'0 28px' }}>
                  {item}<span style={{ margin:'0 4px', opacity:0.35 }}>&nbsp;·&nbsp;</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* MAIN LAYOUT */}
      <div className="mn-layout" style={{ maxWidth:'1600px', margin:'0 auto', padding:'24px', display:'grid', gridTemplateColumns:'1fr 340px', gap:'24px', alignItems:'start' }}>

        {/* LEFT COLUMN */}
        <div style={{ display:'flex', flexDirection:'column', gap:'20px' }}>

          {/* FEATURED NEWS */}
          <div style={{ ...cardStyle, overflow:'hidden' }}>
            {loading ? (
              <div style={{ minHeight:280, display:'flex', alignItems:'center', justifyContent:'center', color:textMuted, fontSize:14 }}>
                Loading latest news…
              </div>
            ) : featured ? (
              <div className="mn-featured" style={{ display:'grid', gridTemplateColumns:'460px 1fr' }}>
                <div className="mn-featured-img" style={{
                  background: featured.urlToImage
                    ? 'none'
                    : 'linear-gradient(135deg, #1a3a2a 0%, #0d2b1e 50%, #061a0e 100%)',
                  backgroundImage: featured.urlToImage ? `url(${featured.urlToImage})` : undefined,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  minHeight:'280px', position:'relative', overflow:'hidden',
                  display:'flex', alignItems:'flex-end', padding:'20px',
                }}>
                  {featured.urlToImage && (
                    <div style={{ position:'absolute', inset:0, background:'linear-gradient(to top, rgba(0,0,0,0.55) 0%, transparent 60%)' }} />
                  )}
                  <span style={{ position:'absolute', top:'16px', left:'16px', background:'#16a34a', color:'#fff', fontSize:'11px', fontWeight:800, padding:'5px 12px', borderRadius:'999px', letterSpacing:'0.08em', zIndex:1 }}>
                    FEATURED NEWS
                  </span>
                  <div style={{ fontSize:'12px', color:'rgba(255,255,255,0.6)', lineHeight:1.4, position:'relative', zIndex:1 }}>
                    {featured.source} · {timeAgo(featured.publishedAt)}
                  </div>
                </div>
                <div style={{ padding:'28px 32px' }}>
                  <div style={{ fontSize:'12px', color:textMuted, marginBottom:'10px', fontWeight:500 }}>
                    {deriveCategory(featured.title, featured.source).label} · {timeAgo(featured.publishedAt)}
                  </div>
                  <h2 style={{ fontSize:'22px', fontWeight:800, lineHeight:1.35, margin:'0 0 14px 0', letterSpacing:'-0.02em' }}>
                    {featured.title}
                  </h2>
                  <p style={{ color:textMuted, fontSize:'15px', lineHeight:1.7, margin:'0 0 20px 0' }}>
                    {featured.description || 'Click to read the full article.'}
                  </p>
                  <div style={{ display:'flex', gap:'24px', alignItems:'flex-start', flexWrap:'wrap' }}>
                    <div>
                      <div style={{ fontSize:'11px', color:textMuted, fontWeight:600, letterSpacing:'0.06em', marginBottom:'6px' }}>AI IMPACT</div>
                      {(() => { const s = deriveSentiment(featured.title, featured.description); return (
                        <span style={{ background: s.up ? '#dcfce7' : s.up === false ? '#fee2e2' : '#f1f5f9', color: s.up ? '#16a34a' : s.up === false ? '#dc2626' : textMuted, padding:'6px 14px', borderRadius:'999px', fontSize:'13px', fontWeight:700 }}>
                          {s.up ? '📈' : s.up === false ? '📉' : '➖'} {s.sentiment}
                        </span>
                      );})()}
                    </div>
                    <div>
                      <div style={{ fontSize:'11px', color:textMuted, fontWeight:600, letterSpacing:'0.06em', marginBottom:'6px' }}>SOURCE</div>
                      <span style={{ border:`1px solid ${borderColor}`, borderRadius:'8px', padding:'5px 10px', fontSize:'12px', fontWeight:600 }}>{featured.source}</span>
                    </div>
                    {featured.url && featured.url !== '#' && (
                      <a href={featured.url} target="_blank" rel="noopener noreferrer" style={{ alignSelf:'flex-end', color:'#06b6d4', fontSize:'13px', fontWeight:600, textDecoration:'none' }}>
                        Read full article →
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ minHeight:280, display:'flex', alignItems:'center', justifyContent:'center', color:textMuted, fontSize:14 }}>
                No featured article available.
              </div>
            )}
          </div>

          {/* AI SUMMARY BAR */}
          <div style={{ ...cardStyle, padding:'16px 20px', display:'flex', alignItems:'center', gap:'16px', flexWrap:'wrap' }}>
            <div style={{ display:'flex', alignItems:'center', gap:'10px', flexShrink:0 }}>
              <div style={{ width:'36px', height:'36px', borderRadius:'50%', background: isDark ? '#1c2128' : '#f1f5f9', display:'grid', placeItems:'center', fontSize:'16px' }}>⚡</div>
              <div>
                <span style={{ fontWeight:700, fontSize:'13px' }}>AI SUMMARY</span>
                <span style={{ color:textMuted, fontSize:'12px', marginLeft:'8px' }}>Live</span>
              </div>
            </div>
            <p style={{ flex:1, color:textMuted, fontSize:'14px', lineHeight:1.5, margin:0, minWidth:'200px' }}>
              {featured
                ? `${featured.source} reports: ${featured.description?.slice(0, 120) || featured.title}${featured.description?.length > 120 ? '…' : ''}`
                : 'Fetching AI market summary from latest headlines…'}
            </p>
          </div>

          {/* FILTER TABS */}
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'16px', flexWrap:'wrap' }}>
            <div className="mn-tabs" style={{ display:'flex', gap:'0', borderBottom:`2px solid ${borderColor}`, flexWrap:'nowrap' }}>
              {tabs.map(tab => (
                <button key={tab} onClick={() => setActiveTab(tab)} style={{
                  padding:'10px 16px', fontSize:'14px', fontWeight:600, cursor:'pointer',
                  border:'none', background:'transparent',
                  color: activeTab === tab ? '#06b6d4' : textMuted,
                  borderBottom: activeTab === tab ? '2px solid #06b6d4' : '2px solid transparent',
                  marginBottom:'-2px', transition:'0.2s', whiteSpace:'nowrap',
                }}>{tab}</button>
              ))}
            </div>
            <div style={{ display:'flex', gap:'10px', flexShrink:0 }}>
              {['Sort: Latest ▾'].map(label => (
                <button key={label} style={{
                  padding:'8px 14px', borderRadius:'999px', border:`1px solid ${borderColor}`,
                  background: isDark ? '#0d1117' : '#fff', color: isDark ? '#fff' : '#0f172a',
                  fontSize:'13px', cursor:'pointer', fontWeight:500,
                }}>{label}</button>
              ))}
            </div>
          </div>

          {/* NEWS GRID */}
          {loading ? (
            <div style={{ textAlign:'center', padding:'40px', color:textMuted }}>Loading articles…</div>
          ) : (
            <div className="mn-news-grid" style={{ display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:'16px' }}>
              {displayArticles.map((article, i) => {
                const { sentiment, up } = deriveSentiment(article.title, article.description);
                const { label, catBg, catColor } = deriveCategory(article.title, article.source);
                const gradient = CARD_GRADIENTS[i % CARD_GRADIENTS.length];
                return (
                  <a key={i} href={article.url} target="_blank" rel="noopener noreferrer"
                    style={{ ...cardStyle, overflow:'hidden', cursor:'pointer', textDecoration:'none', color:'inherit', display:'block' }}>
                    <div style={{ height:'140px', background: article.urlToImage ? 'none' : gradient, backgroundImage: article.urlToImage ? `url(${article.urlToImage})` : undefined, backgroundSize:'cover', backgroundPosition:'center', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'36px' }}>
                      {!article.urlToImage && (up === true ? '📈' : up === false ? '📉' : '📊')}
                    </div>
                    <div style={{ padding:'16px' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'10px' }}>
                        <span style={{ fontSize:'10px', fontWeight:700, letterSpacing:'0.08em', padding:'3px 8px', borderRadius:'999px', background:catBg, color:catColor }}>{label}</span>
                        <span style={{ fontSize:'12px', color:textMuted }}>{timeAgo(article.publishedAt)}</span>
                      </div>
                      <h3 style={{ fontSize:'15px', fontWeight:700, lineHeight:1.4, margin:'0 0 8px 0', letterSpacing:'-0.01em' }}>{article.title}</h3>
                      <p style={{ fontSize:'13px', color:textMuted, lineHeight:1.5, margin:'0 0 12px 0' }}>{article.description?.slice(0, 80) || article.source}</p>
                      <div style={{ display:'flex', alignItems:'center', gap:'6px' }}>
                        <span style={{ fontSize:'12px' }}>{up === true ? '📈' : up === false ? '📉' : '➖'}</span>
                        <span style={{ fontSize:'12px', fontWeight:700, color: up === true ? green : up === false ? red : textMuted }}>{sentiment}</span>
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          )}

          {/* VIEW MORE */}
          {!loading && hasMore && (
            <div style={{ textAlign:'center' }}>
              <button
                onClick={loadMore}
                disabled={loadingMore}
                style={{
                  padding:'12px 32px', borderRadius:'999px', border:`1px solid ${borderColor}`,
                  background: isDark ? '#0d1117' : '#fff', color: isDark ? '#fff' : '#0f172a',
                  fontWeight:600, fontSize:'14px', cursor: loadingMore ? 'default' : 'pointer',
                  display:'inline-flex', alignItems:'center', gap:'8px', opacity: loadingMore ? 0.6 : 1,
                }}
              >{loadingMore ? 'Loading…' : 'View More News ▼'}</button>
            </div>
          )}

          {/* BOTTOM: AI INSIGHTS + SECTOR PULSE (real, shared component) */}
          <div className="mn-bottom-grid" style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' }}>
            <div style={{ ...cardStyle, padding:'20px' }}>
              <div style={{ display:'flex', alignItems:'center', gap:'8px', marginBottom:'16px' }}>
                <span style={{ fontSize:'16px' }}>⚡</span>
                <span style={{ fontWeight:700, fontSize:'13px', letterSpacing:'0.04em' }}>AI MARKET INSIGHTS</span>
                <span style={{ color:textMuted, fontSize:'12px', marginLeft:'auto' }}>
                  {breadth ? (breadth.isLive ? 'Live' : 'Last session') : ''}
                </span>
              </div>
              {insightBullets.length === 0 && (
                <p style={{ fontSize:'13px', color:textMuted, margin:0 }}>Awaiting live market data…</p>
              )}
              {insightBullets.map((item, i) => (
                <div key={i} style={{ display:'flex', alignItems:'flex-start', gap:'12px', marginBottom:'12px' }}>
                  <span style={{ width:'32px', height:'32px', borderRadius:'50%', background:item.bg, display:'flex', alignItems:'center', justifyContent:'center', fontSize:'16px', flexShrink:0 }}>{item.emoji}</span>
                  <p style={{ fontSize:'13px', color:textMuted, lineHeight:1.5, margin:0 }}>{item.text}</p>
                </div>
              ))}
            </div>
            {/* Same real SectorPulse as the dashboard (compact: top 3 + bottom 3 by real changePct) — same REST + WS push */}
            <div style={{ ...cardStyle, padding:'20px' }}>
              <SectorPulse variant="compact" limit={6} />
            </div>
          </div>

        </div>

        {/* RIGHT SIDEBAR */}
        <div className="mn-sidebar" style={{ display:'flex', flexDirection:'column', gap:'16px', position:'sticky', top:'100px' }}>

          {/* TRENDING STOCKS */}
          <div style={{ ...cardStyle, padding:'20px' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'16px' }}>
              <h3 style={{ fontSize:'13px', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', margin:0 }}>Trending Stocks</h3>
              {stocksLive
                ? <span style={{ fontSize:'10px', fontWeight:700, padding:'3px 8px', borderRadius:'999px', background:'#dcfce7', color:'#16a34a', letterSpacing:'0.06em' }}>LIVE</span>
                : <span style={{ fontSize:'10px', fontWeight:700, padding:'3px 8px', borderRadius:'999px', background: isDark ? '#1c2128' : '#f1f5f9', color:textMuted, letterSpacing:'0.06em' }}>Market Closed</span>
              }
            </div>
            {trendingStocks.map(s => (
              <div key={s.rank} style={{ display:'flex', alignItems:'center', gap:'12px', padding:'10px 0', borderBottom:`1px solid ${borderColor}` }}>
                <span style={{ width:'20px', color:textMuted, fontSize:'13px', fontWeight:600, flexShrink:0 }}>{s.rank}</span>
                <div style={{ width:'32px', height:'32px', borderRadius:'50%', background: isDark ? '#1c2128' : '#f1f5f9', display:'grid', placeItems:'center', fontSize:'12px', fontWeight:700, flexShrink:0 }}>{s.symbol.slice(0,1)}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontWeight:700, fontSize:'13px' }}>{s.symbol}</div>
                  <div style={{ fontSize:'12px', color:textMuted }}>{s.price ?? '—'}</div>
                </div>
                {s.change != null
                  ? <span style={{ fontWeight:700, fontSize:'13px', color: s.up ? green : red, flexShrink:0 }}>{s.change} {s.up ? '↑' : '↓'}</span>
                  : <span style={{ fontWeight:600, fontSize:'13px', color:textMuted, flexShrink:0 }}>—</span>
                }
              </div>
            ))}
          </div>

          {/* FEAR & GREED */}
          {(() => {
            const score     = fng.score ?? 50;
            const zone      = fng.zone  ?? 'Neutral';
            const isLoading = fng.score === null;
            // Semicircle: center (110,105) radius 85, sweep from 180° (left) to 0° (right)
            // score 0 → 180°, score 100 → 0°
            const angleDeg  = 180 - score * 1.8;
            const angleRad  = (angleDeg * Math.PI) / 180;
            const nx        = Math.round((110 + 72 * Math.cos(angleRad)) * 10) / 10;
            const ny        = Math.round((105 - 72 * Math.sin(angleRad)) * 10) / 10;
            const zoneColor = score <= 20 ? '#ef4444' : score <= 40 ? '#f97316' : score <= 60 ? '#f59e0b' : score <= 80 ? '#84cc16' : '#22c55e';
            const updatedTime = fng.updatedAt
              ? new Date(fng.updatedAt).toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit' })
              : null;
            return (
              <div style={{ ...cardStyle, padding:'20px' }}>
                <h3 style={{ fontSize:'13px', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', margin:'0 0 16px 0' }}>Fear &amp; Greed Index</h3>
                <div style={{ position:'relative', height:'130px', marginBottom:'8px' }}>
                  <svg viewBox="0 0 220 120" style={{ width:'100%', height:'100%' }}>
                    <path d="M 25 105 A 85 85 0 0 1 195 105" fill="none" stroke={isDark ? '#1F2937' : '#e5e7eb'} strokeWidth="18" strokeLinecap="round" />
                    <path d="M 25 105 A 85 85 0 0 1 80 32"  fill="none" stroke="#ef4444" strokeWidth="18" strokeLinecap="round" opacity="0.7" />
                    <path d="M 80 32 A 85 85 0 0 1 140 32"  fill="none" stroke="#f59e0b" strokeWidth="18" strokeLinecap="round" opacity="0.7" />
                    <path d="M 140 32 A 85 85 0 0 1 195 105" fill="none" stroke="#22c55e" strokeWidth="18" strokeLinecap="round" opacity="0.7" />
                    {!isLoading && (
                      <>
                        <line x1="110" y1="105" x2={nx} y2={ny} stroke={isDark ? '#e6edf3' : '#0f172a'} strokeWidth="3" strokeLinecap="round" />
                        <circle cx="110" cy="105" r="6" fill={isDark ? '#e6edf3' : '#0f172a'} />
                      </>
                    )}
                  </svg>
                  <div style={{ position:'absolute', bottom:'8px', left:'50%', transform:'translateX(-50%)', textAlign:'center' }}>
                    {isLoading
                      ? <div style={{ fontSize:'13px', color:textMuted }}>Loading…</div>
                      : <>
                          <div style={{ fontSize:'32px', fontWeight:800, lineHeight:1 }}>{score}</div>
                          <div style={{ fontSize:'13px', color:zoneColor, fontWeight:700 }}>{zone}</div>
                        </>
                    }
                  </div>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:'11px', fontWeight:600 }}>
                  <span style={{ color:red }}>0<br />Extreme Fear</span>
                  <span style={{ color:green, textAlign:'right' }}>100<br />Extreme Greed</span>
                </div>
                <div style={{ marginTop:'10px', fontSize:'11px', color:textMuted, textAlign:'center' }}>
                  Based on {fng.articles?.length || 0} recent headlines{updatedTime ? ` · updated ${updatedTime}` : ''}
                </div>
              </div>
            );
          })()}

          {/* UPCOMING EVENTS */}
          <div style={{ ...cardStyle, padding:'20px' }}>
            <UpcomingEvents isDark={isDark} borderColor={borderColor} green={green} />
          </div>

          {/* MOST ACTIVE — real top-6 tracked symbols by traded volume */}
          <div style={{ ...cardStyle, padding:'20px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', margin:'0 0 14px 0' }}>
              <h3 style={{ fontSize:'13px', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', margin:0 }}>Most Active</h3>
              <span style={{ color:textMuted, fontSize:'11px' }}>by volume</span>
            </div>
            {mostActive === null && <p style={{ color:textMuted, fontSize:'13px', margin:0 }}>Loading…</p>}
            {Array.isArray(mostActive) && mostActive.length === 0 && (
              <p style={{ color:textMuted, fontSize:'13px', margin:0 }}>Volume data unavailable right now.</p>
            )}
            <div style={{ display:'flex', flexWrap:'wrap', gap:'8px' }}>
              {(mostActive ?? []).map(s => (
                <span key={s.symbol} title={`${Number(s.volume).toLocaleString('en-IN')} shares traded`} style={{ padding:'7px 14px', borderRadius:'999px', border:`1px solid ${borderColor}`, background: isDark ? '#0d1117' : '#f8fafc', fontSize:'13px', fontWeight:600 }}>
                  {s.symbol} <span style={{ color:textMuted, fontSize:'11px', fontWeight:500 }}>{fmtVolume(s.volume)}</span>
                </span>
              ))}
            </div>
          </div>

          {/* NEWS SENTIMENT — derived from live articles */}
          <div style={{ ...cardStyle, padding:'20px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'14px' }}>
              <h3 style={{ fontSize:'13px', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', margin:0 }}>News Sentiment</h3>
              <span style={{ color:textMuted, fontSize:'12px' }}>Today</span>
            </div>
            {(() => {
              const total   = articles.length || 1;
              const bull    = articles.filter(a => deriveSentiment(a.title, a.description).up === true).length;
              const bear    = articles.filter(a => deriveSentiment(a.title, a.description).up === false).length;
              const neutral = total - bull - bear;
              const bPct    = Math.round((bull    / total) * 100);
              const rPct    = Math.round((bear    / total) * 100);
              const nPct    = 100 - bPct - rPct;
              return (
                <>
                  <div style={{ display:'flex', alignItems:'center', gap:'12px', marginBottom:'10px', flexWrap:'wrap' }}>
                    <span style={{ color:green, fontWeight:800, fontSize:'15px' }}>Bullish</span>
                    <span style={{ fontWeight:800, fontSize:'15px' }}>{bPct}%</span>
                    <span style={{ color:textMuted, fontSize:'13px' }}>Neutral {nPct}%</span>
                    <span style={{ color:red, fontWeight:700, fontSize:'13px' }}>Bearish {rPct}%</span>
                  </div>
                  <div style={{ height:'8px', borderRadius:'999px', overflow:'hidden', display:'flex' }}>
                    <div style={{ width:`${bPct}%`, background:green }} />
                    <div style={{ width:`${nPct}%`, background: isDark ? '#374151' : '#94a3b8' }} />
                    <div style={{ width:`${rPct}%`, background:red }} />
                  </div>
                </>
              );
            })()}
          </div>

        </div>
      </div>

      {/* ── FOOTER ── */}
      <Footer />
    </div>
  );
}
