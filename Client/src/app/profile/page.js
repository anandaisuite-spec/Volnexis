'use client';

/**
 * /profile — User Profile page with its own app shell per the mockup:
 * dark left sidebar (real routes; items without a destination are
 * honestly disabled), top header (title, search stub, theme toggle,
 * bell stub — no fake badge counts — and the signed-in user chip),
 * then the 3-column content grid:
 *   Left:   avatar + identity + contact + real completion checklist
 *   Center: tabs (Profile live) + Personal Information form (PATCH)
 *   Right:  Quick Actions, Trading Overview (real per-uid aggregation
 *           — factual account stats only), Account Status
 * The global Navbar hides itself on this route (see Navbar.jsx).
 * All data from GET /api/user/profile with the Firebase ID token.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Mail, Phone, Calendar, Camera, Crown, Pencil, Lock, Download,
  MonitorSmartphone, Trash2, ChevronRight, ChevronDown, TrendingUp, BadgeCheck,
  Wallet, Sparkles, ShieldCheck, User as UserIcon, Settings2, Newspaper, Shield,
  BarChart3, X, Home, Bot, MessageSquare, CandlestickChart, Search, Bell,
  LogOut, Sun, Moon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { getIdToken, sendPasswordReset } from '@/services/authService';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const BLUE     = '#277EFF';

const SUB_LABEL  = { free: 'Free Member', basic: 'Basic Member', pro: 'Pro Member' };
const SUB_SHORT  = { free: 'Free Trader', basic: 'Basic Trader', pro: 'Pro Trader' };
const TRADING_STYLES    = ['Intraday', 'Swing Trader', 'Positional', 'Long-term Investor'];
const EXPERIENCE_LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

// Sidebar navigation — only real destinations get an href; the rest are
// honestly disabled until their pages exist.
const NAV = [
  { label: 'Dashboard',       Icon: Home,              href: '/dashboard' },
  { label: 'AI Insights',     Icon: Bot,               href: '/ai-visual' },
  { label: 'Chat Log',        Icon: MessageSquare,     href: '/chat-log' },
  { label: 'Market Watch',    Icon: CandlestickChart,  disabled: true },
  { label: 'News & Insights', Icon: Newspaper,         href: '/market-news' },
  { label: 'Trading',         Icon: TrendingUp,        disabled: true },
  { label: 'Preferences',     Icon: Settings2,         disabled: true },
  { label: 'User Profile',    Icon: UserIcon,          active: true },
  { label: 'Security',        Icon: Shield,            disabled: true },
];

function fmtLastLogin(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  const time  = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return today ? `Today, ${time}` : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtMemberSince(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export default function ProfilePage() {
  const router = useRouter();
  const { user, loading, saveUser, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const [data,    setData]    = useState(null);   // { profile, overview, completion }
  const [error,   setError]   = useState('');
  const [notice,  setNotice]  = useState('');
  const [editing, setEditing] = useState(false);
  const [saving,  setSaving]  = useState(false);
  const [form,    setForm]    = useState({});
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showUserMenu,    setShowUserMenu]    = useState(false);
  const [pwSending, setPwSending] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!loading && !user) router.push('/');
  }, [user, loading, router]);

  const authedFetch = useCallback(async (path, opts = {}) => {
    const token = await getIdToken();
    if (!token) throw new Error('Not signed in');
    const res = await fetch(path, {
      ...opts,
      headers: { ...(opts.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.message || `Request failed (${res.status})`);
    return json.data;
  }, []);

  useEffect(() => {
    if (!user) return;
    authedFetch('/api/user/profile')
      .then(setData)
      .catch((e) => setError(e.message));
  }, [user, authedFetch]);

  if (loading || !user) return null;

  const p          = data?.profile ?? null;
  const overview   = data?.overview ?? null;
  const completion = data?.completion ?? null;

  // ── Theme tokens (app CSS-var convention; sidebar is always dark) ─
  const cardStyle = {
    background: 'var(--bg-card)', border: '1px solid var(--border-subtle)',
    borderRadius: 18, boxShadow: isDark ? 'none' : '0 4px 16px rgba(15,23,42,.05)',
  };
  const textMain  = 'var(--text-primary)';
  const textMuted = 'var(--text-secondary)';
  const inputStyle = (enabled) => ({
    width: '100%', boxSizing: 'border-box', padding: '11px 14px',
    background: enabled ? 'var(--input-bg)' : (isDark ? '#0D1220' : '#F1F5F9'),
    border: '1px solid var(--border-primary)', borderRadius: 10,
    color: enabled ? textMain : textMuted, fontSize: 13.5, outline: 'none',
  });
  const labelStyle = { fontSize: 12, color: textMuted, fontWeight: 600, marginBottom: 6, display: 'block' };

  const startEdit = () => {
    setForm({
      name: p.name, phone: p.phone, bio: p.bio,
      tradingStyle: p.tradingStyle, experienceLevel: p.experienceLevel,
    });
    setNotice(''); setError(''); setEditing(true);
  };

  const saveEdit = async () => {
    setSaving(true); setError('');
    try {
      const updated = await authedFetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setData(updated);
      setEditing(false);
      setNotice('Profile updated.');
      // Keep the localStorage mirror in sync with the new name.
      if (form.name && form.name !== user.name) saveUser({ ...user, name: form.name });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file) => {
    if (!file) return;
    setError(''); setNotice('');
    if (!['image/jpeg', 'image/png'].includes(file.type)) { setError('Only JPG or PNG images are allowed'); return; }
    if (file.size > 2 * 1024 * 1024) { setError('Image too large — 2 MB max'); return; }
    try {
      const fd = new FormData();
      fd.append('file', file);
      const updated = await authedFetch('/api/user/avatar', { method: 'POST', body: fd });
      setData(updated);
      setNotice('Profile picture updated.');
    } catch (e) {
      setError(e.message);
    }
  };

  const handleChangePassword = async () => {
    setError(''); setNotice(''); setPwSending(true);
    try {
      await sendPasswordReset(p.email);
      setNotice(`Password reset email sent to ${p.email}.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setPwSending(false);
    }
  };

  const handleDownloadData = () => {
    // Real export of this account's data (profile + computed stats).
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `volnexis-data-${p.username || p.uid}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const tabs = [
    { label: 'Profile',         Icon: UserIcon,  active: true },
    { label: 'Preferences',     Icon: Settings2, active: false },
    { label: 'News & Insights', Icon: Newspaper, active: false },
    { label: 'Security',        Icon: Shield,    active: false },
    { label: 'Account Summary', Icon: BarChart3, active: false },
  ];

  const quickActions = [
    { label: 'Change Password', Icon: Lock, color: textMuted,
      onClick: handleChangePassword, busy: pwSending, busyLabel: 'Sending…' },
    { label: 'Download My Data', Icon: Download, color: textMuted, onClick: handleDownloadData },
    { label: 'Manage Sessions', Icon: MonitorSmartphone, color: textMuted,
      disabled: true, title: 'Session management coming soon' },
    { label: 'Delete Account', Icon: Trash2, color: '#EF4444', onClick: () => setShowDeleteModal(true) },
  ];

  const overviewRows = overview ? [
    { Icon: TrendingUp, tint: 'rgba(39,126,255,0.12)',  color: '#4DA6FF', label: 'Total Trades',
      value: overview.totalTrades },
    { Icon: BadgeCheck, tint: 'rgba(245,158,11,0.12)',  color: '#F59E0B', label: 'Win Rate',
      value: overview.winRate != null ? `${overview.winRate}%` : '—' },
    { Icon: Wallet,     tint: 'rgba(16,185,129,0.12)',  color: '#10B981', label: 'Portfolio Value',
      value: overview.portfolioValue > 0 ? `₹${Number(overview.portfolioValue).toLocaleString('en-IN')}` : '—' },
    { Icon: Sparkles,   tint: 'rgba(124,92,255,0.12)',  color: '#7C5CFF', label: 'Favourite Asset',
      value: overview.favouriteAsset ?? '—' },
  ] : [];

  const avatarNode = (size, fontSize) => (
    p?.avatar
      ? <img src={`${API_BASE}${p.avatar}`} alt={p.name} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover' }} />
      : <div style={{ width: size, height: size, borderRadius: '50%', background: BLUE, color: '#fff', display: 'grid', placeContent: 'center', fontSize, fontWeight: 700 }}>
          {(p?.name ?? user.name)?.charAt(0).toUpperCase()}
        </div>
  );

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-secondary)' }}>
      <style>{`
        .pf-grid { display: grid; grid-template-columns: 285px 1fr 295px; gap: 18px; align-items: start; }
        @media (max-width: 1360px) { .pf-grid { grid-template-columns: 1fr 1fr; } .pf-center { grid-column: 1 / -1; order: -1; } }
        @media (max-width: 760px)  { .pf-grid { grid-template-columns: 1fr; } .pf-search { display: none; } }
        @media (max-width: 900px)  { .pf-sidebar { display: none !important; } }
        .pf-action:hover:not([data-disabled="true"]) { background: var(--accent-blue-bg); }
        .pf-nav:hover:not([data-disabled="true"]):not([data-active="true"]) { background: rgba(255,255,255,0.06); }
      `}</style>

      {/* ══ SIDEBAR (always dark, per mockup) ══ */}
      <aside className="pf-sidebar" style={{
        width: 232, flexShrink: 0, position: 'sticky', top: 0, height: '100vh',
        background: 'linear-gradient(180deg, #0A0F1E 0%, #0B1226 100%)',
        borderRight: '1px solid #1A2338', display: 'flex', flexDirection: 'column',
        padding: '22px 14px 18px',
      }}>
        <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px 22px', textDecoration: 'none' }}>
          <img src="/logo.png.png" alt="Volnexis" style={{ height: 34, width: 'auto', mixBlendMode: 'screen' }} />
          <img src="/logo-text.png.png" alt="Volnexis" style={{ height: 16, width: 'auto', mixBlendMode: 'screen' }} />
        </Link>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {NAV.map(({ label, Icon, href, disabled, active }) => {
            const inner = (
              <>
                <Icon size={17} />
                <span>{label}</span>
              </>
            );
            const baseStyle = {
              display: 'flex', alignItems: 'center', gap: 12, padding: '11px 12px',
              borderRadius: 10, fontSize: 13.5, fontWeight: 600, textDecoration: 'none',
              border: 'none', background: 'none', width: '100%', textAlign: 'left',
              transition: 'background 0.15s',
            };
            if (active) return (
              <span key={label} className="pf-nav" data-active="true" style={{
                ...baseStyle, position: 'relative', color: '#fff',
                background: 'linear-gradient(90deg, rgba(39,126,255,0.28), rgba(39,126,255,0.10))',
                boxShadow: 'inset 0 0 0 1px rgba(39,126,255,0.35)',
              }}>
                <span style={{ position: 'absolute', left: 0, top: 8, bottom: 8, width: 3, borderRadius: 999, background: BLUE }} />
                {inner}
              </span>
            );
            if (disabled) return (
              <span key={label} className="pf-nav" data-disabled="true" title={`${label} — coming soon`} style={{
                ...baseStyle, color: '#4A5670', cursor: 'not-allowed',
              }}>
                {inner}
              </span>
            );
            return (
              <Link key={label} href={href} className="pf-nav" style={{ ...baseStyle, color: '#8B95A5', cursor: 'pointer' }}>
                {inner}
              </Link>
            );
          })}
        </nav>

        <button
          onClick={logout}
          className="pf-nav"
          style={{
            marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 12,
            padding: '11px 12px', borderRadius: 10, fontSize: 13.5, fontWeight: 600,
            background: 'none', border: 'none', color: '#8B95A5', cursor: 'pointer', textAlign: 'left',
          }}
        >
          <LogOut size={17} /> Logout
        </button>
      </aside>

      {/* ══ MAIN ══ */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Header */}
        <header style={{
          display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap',
          padding: '18px 28px', borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-card)',
        }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, color: textMain, letterSpacing: '-0.02em' }}>User Profile</h1>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Manage your personal information, preferences and account settings
            </p>
          </div>

          {/* Search — no search backend exists yet, honestly disabled */}
          <div className="pf-search" style={{ flex: 1, maxWidth: 360, margin: '0 auto', position: 'relative' }}>
            <Search size={15} color={textMuted} style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              disabled
              placeholder="Search anything…"
              title="Search coming soon"
              style={{
                width: '100%', boxSizing: 'border-box', padding: '10px 14px 10px 38px',
                background: 'var(--input-bg)', border: '1px solid var(--border-primary)',
                borderRadius: 999, fontSize: 13, color: textMuted, outline: 'none',
                opacity: 0.65, cursor: 'not-allowed',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginLeft: 'auto' }}>
            {/* Theme toggle — real */}
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              style={{
                display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px',
                background: 'var(--input-bg)', border: '1px solid var(--border-primary)',
                borderRadius: 999, cursor: 'pointer', color: textMuted,
              }}
            >
              <Sun size={13} opacity={isDark ? 0.4 : 1} />
              <Moon size={13} opacity={isDark ? 1 : 0.4} />
            </button>

            {/* Notifications — no notification system exists, no fake badge */}
            <button
              disabled
              title="Notifications coming soon"
              style={{ background: 'none', border: 'none', color: textMuted, opacity: 0.5, cursor: 'not-allowed', display: 'grid', placeContent: 'center' }}
            >
              <Bell size={18} />
            </button>

            {/* User chip */}
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setShowUserMenu((v) => !v)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              >
                {avatarNode(38, 15)}
                <span style={{ textAlign: 'left' }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: textMain }}>{p?.name ?? user.name}</span>
                  <span style={{ display: 'block', fontSize: 11, color: textMuted }}>{SUB_SHORT[p?.subscription] ?? 'Trader'}</span>
                </span>
                <ChevronDown size={14} color={textMuted} />
              </button>
              {showUserMenu && (
                <div style={{
                  position: 'absolute', right: 0, top: 48, zIndex: 200, minWidth: 160,
                  background: 'var(--modal-bg)', border: '1px solid var(--border-subtle)',
                  borderRadius: 12, padding: '6px 0', boxShadow: '0 8px 32px rgba(0,0,0,0.20)',
                }}>
                  <button
                    onClick={() => { setShowUserMenu(false); logout(); }}
                    style={{ width: '100%', padding: '10px 16px', background: 'none', border: 'none', textAlign: 'left', fontSize: 13.5, cursor: 'pointer', color: '#dc2626', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 9 }}
                  >
                    <LogOut size={14} /> Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Content */}
        <div style={{ padding: '24px 28px 48px' }}>
          {error && (
            <div style={{ marginBottom: 14, fontSize: 13, color: '#D93036', background: 'rgba(229,72,77,0.08)', border: '1px solid rgba(229,72,77,0.22)', borderRadius: 10, padding: '9px 14px' }}>{error}</div>
          )}
          {notice && (
            <div style={{ marginBottom: 14, fontSize: 13, color: '#18794E', background: 'rgba(24,121,78,0.08)', border: '1px solid rgba(24,121,78,0.22)', borderRadius: 10, padding: '9px 14px' }}>{notice}</div>
          )}

          {!data && !error && (
            <p style={{ color: textMuted, fontSize: 14, margin: 0 }}>Loading your profile…</p>
          )}

          {p && (
            <div className="pf-grid">
              {/* ══ LEFT COLUMN ══ */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {/* Identity card */}
                <div style={{ ...cardStyle, padding: '28px 24px', textAlign: 'center' }}>
                  <div style={{ position: 'relative', width: 108, height: 108, margin: '0 auto 14px' }}>
                    {p.avatar
                      ? <img src={`${API_BASE}${p.avatar}`} alt={p.name} style={{ width: 108, height: 108, borderRadius: '50%', objectFit: 'cover', border: '3px solid var(--border-primary)' }} />
                      : <div style={{ width: 108, height: 108, borderRadius: '50%', background: BLUE, color: '#fff', display: 'grid', placeContent: 'center', fontSize: 40, fontWeight: 700 }}>
                          {p.name?.charAt(0).toUpperCase()}
                        </div>}
                    <button
                      onClick={() => fileRef.current?.click()}
                      aria-label="Upload new profile picture"
                      style={{
                        position: 'absolute', bottom: 2, right: 2, width: 32, height: 32,
                        borderRadius: '50%', background: BLUE, border: '2px solid var(--bg-card)',
                        color: '#fff', display: 'grid', placeContent: 'center', cursor: 'pointer',
                      }}
                    >
                      <Camera size={15} />
                    </button>
                    <input
                      ref={fileRef} type="file" accept="image/jpeg,image/png" hidden
                      onChange={(e) => { uploadAvatar(e.target.files?.[0]); e.target.value = ''; }}
                    />
                  </div>

                  <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: textMain }}>{p.name}</h2>
                  <p style={{ margin: '4px 0 10px', fontSize: 13, color: BLUE, fontWeight: 600 }}>
                    {p.role === 'professional' ? 'Professional Trader' : 'Trader'}
                  </p>
                  {/* Membership pill — sourced from the real subscription tier */}
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 14px',
                    borderRadius: 999, background: 'var(--accent-blue-bg)', border: '1px solid var(--accent-blue-border)',
                    color: BLUE, fontSize: 12, fontWeight: 700,
                  }}>
                    <Crown size={13} /> {SUB_LABEL[p.subscription] ?? 'Member'}
                  </span>

                  <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 18, paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'left' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: textMuted }}>
                      <Mail size={14} style={{ flexShrink: 0 }} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.email}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: textMuted }}>
                      <Phone size={14} style={{ flexShrink: 0 }} /> {p.phone || <span style={{ opacity: 0.6 }}>No phone added</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: textMuted }}>
                      <Calendar size={14} style={{ flexShrink: 0 }} /> Member since {fmtMemberSince(p.memberSince)}
                    </div>
                  </div>
                </div>

                {/* Profile Completion — real checklist from the API */}
                {completion && (
                  <div style={{ ...cardStyle, padding: '20px 22px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: textMain }}>Profile Completion</span>
                      <span style={{ fontSize: 12, color: textMuted }}>{completion.percent}% Complete</span>
                    </div>
                    <div style={{ height: 8, borderRadius: 999, background: 'var(--bg-card-inner)', overflow: 'hidden', marginBottom: 16 }}>
                      <div style={{ width: `${completion.percent}%`, height: '100%', background: BLUE, borderRadius: 999, transition: 'width 0.4s ease' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {completion.items.map((item) => (
                        <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: textMuted }}>
                          <span style={{
                            width: 16, height: 16, borderRadius: '50%', flexShrink: 0,
                            background: item.done ? '#10B981' : 'transparent',
                            border: item.done ? 'none' : `1.5px solid ${isDark ? '#374151' : '#CBD5E1'}`,
                            display: 'grid', placeContent: 'center',
                          }}>
                            {item.done && <BadgeCheck size={11} color="#fff" />}
                          </span>
                          <span style={{ opacity: item.done ? 1 : 0.65 }}>{item.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ══ CENTER COLUMN ══ */}
              <div className="pf-center" style={{ ...cardStyle, padding: '6px 26px 28px' }}>
                {/* Tabs — Profile live, the rest stubbed for this pass */}
                <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto' }}>
                  {tabs.map(({ label, Icon, active }) => (
                    <button
                      key={label}
                      disabled={!active}
                      title={active ? undefined : `${label} — coming soon`}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 7, padding: '14px 14px',
                        background: 'none', border: 'none', whiteSpace: 'nowrap',
                        borderBottom: active ? `2px solid ${BLUE}` : '2px solid transparent',
                        color: active ? BLUE : textMuted, fontSize: 13, fontWeight: 600,
                        cursor: active ? 'default' : 'not-allowed', opacity: active ? 1 : 0.55,
                      }}
                    >
                      <Icon size={15} /> {label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', margin: '22px 0 20px', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: textMain }}>Personal Information</h3>
                    <p style={{ margin: '4px 0 0', fontSize: 12.5, color: textMuted }}>Update your personal details and contact information</p>
                  </div>
                  {!editing ? (
                    <button onClick={startEdit} style={{
                      display: 'flex', alignItems: 'center', gap: 7, padding: '10px 18px',
                      background: BLUE, border: 'none', borderRadius: 10, color: '#fff',
                      fontSize: 13, fontWeight: 600, cursor: 'pointer', boxShadow: 'var(--shadow-blue)',
                    }}>
                      <Pencil size={14} /> Edit Profile
                    </button>
                  ) : (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={() => setEditing(false)} disabled={saving} style={{
                        padding: '10px 16px', background: 'none', border: '1px solid var(--border-primary)',
                        borderRadius: 10, color: textMuted, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                      }}>Cancel</button>
                      <button onClick={saveEdit} disabled={saving} style={{
                        padding: '10px 18px', background: saving ? '#4B5563' : BLUE, border: 'none',
                        borderRadius: 10, color: '#fff', fontSize: 13, fontWeight: 600,
                        cursor: saving ? 'wait' : 'pointer',
                      }}>{saving ? 'Saving…' : 'Save Changes'}</button>
                    </div>
                  )}
                </div>

                {/* Form grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div>
                    <label style={labelStyle}>Full Name</label>
                    <input
                      value={editing ? form.name : p.name} disabled={!editing}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      style={inputStyle(editing)}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Username</label>
                    <input value={p.username} disabled style={inputStyle(false)} title="Username is derived from your email" />
                  </div>
                  <div>
                    <label style={{ ...labelStyle, display: 'flex', justifyContent: 'space-between' }}>
                      <span>Email Address</span>
                      <button
                        onClick={() => setNotice('Email change is coming soon.')}
                        style={{ background: 'none', border: 'none', padding: 0, color: BLUE, fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                      >Change email</button>
                    </label>
                    <input value={p.email} disabled style={inputStyle(false)} />
                  </div>
                  <div>
                    <label style={labelStyle}>Phone Number</label>
                    <input
                      value={editing ? form.phone : (p.phone || '')} disabled={!editing}
                      placeholder="+91 …"
                      onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                      style={inputStyle(editing)}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Trading Style</label>
                    <select
                      value={editing ? form.tradingStyle : (p.tradingStyle || '')} disabled={!editing}
                      onChange={(e) => setForm((f) => ({ ...f, tradingStyle: e.target.value }))}
                      style={inputStyle(editing)}
                    >
                      <option value="">Not set</option>
                      {TRADING_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={labelStyle}>Experience Level</label>
                    <select
                      value={editing ? form.experienceLevel : (p.experienceLevel || '')} disabled={!editing}
                      onChange={(e) => setForm((f) => ({ ...f, experienceLevel: e.target.value }))}
                      style={inputStyle(editing)}
                    >
                      <option value="">Not set</option>
                      {EXPERIENCE_LEVELS.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={labelStyle}>Bio</label>
                    <textarea
                      value={editing ? form.bio : (p.bio || '')} disabled={!editing} rows={3}
                      placeholder="Tell us about your trading journey…"
                      onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                      style={{ ...inputStyle(editing), resize: 'vertical', fontFamily: 'inherit' }}
                    />
                  </div>
                </div>

                {/* Change picture strip */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderTop: '1px solid var(--border-subtle)', marginTop: 22, paddingTop: 18, flexWrap: 'wrap' }}>
                  <div>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: textMain }}>Change Profile Picture</p>
                    <p style={{ margin: '3px 0 0', fontSize: 12, color: textMuted }}>Upload a new profile picture. JPG, PNG up to 2MB.</p>
                  </div>
                  <button onClick={() => fileRef.current?.click()} style={{
                    display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px',
                    background: 'none', border: '1px solid var(--border-primary)', borderRadius: 10,
                    color: textMain, fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  }}>
                    <Camera size={14} /> Upload New
                  </button>
                </div>
              </div>

              {/* ══ RIGHT COLUMN ══ */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {/* Quick Actions */}
                <div style={{ ...cardStyle, padding: '18px 16px' }}>
                  <h3 style={{ margin: '0 6px 10px', fontSize: 15, fontWeight: 700, color: textMain }}>Quick Actions</h3>
                  {quickActions.map(({ label, Icon, color, onClick, disabled, title, busy, busyLabel }) => (
                    <button
                      key={label}
                      className="pf-action"
                      data-disabled={disabled ? 'true' : 'false'}
                      onClick={disabled ? undefined : onClick}
                      disabled={disabled || busy}
                      title={title}
                      style={{
                        width: '100%', display: 'flex', alignItems: 'center', gap: 12,
                        padding: '12px 10px', background: 'none', border: 'none', borderRadius: 10,
                        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
                        color: label === 'Delete Account' ? '#EF4444' : textMain, fontSize: 13.5, fontWeight: 600,
                        textAlign: 'left', transition: 'background 0.15s',
                      }}
                    >
                      <Icon size={16} color={label === 'Delete Account' ? '#EF4444' : color} />
                      <span style={{ flex: 1 }}>{busy ? busyLabel : label}</span>
                      <ChevronRight size={15} color={textMuted} />
                    </button>
                  ))}
                </div>

                {/* Trading Overview — real per-uid aggregation, factual only */}
                <div style={{ ...cardStyle, padding: '20px 20px' }}>
                  <h3 style={{ margin: '0 0 14px', fontSize: 15, fontWeight: 700, color: textMain }}>Trading Overview</h3>
                  {overviewRows.length === 0 && <p style={{ margin: 0, fontSize: 13, color: textMuted }}>No data yet.</p>}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {overviewRows.map(({ Icon, tint, color, label, value }) => (
                      <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ width: 34, height: 34, borderRadius: 10, background: tint, display: 'grid', placeContent: 'center', flexShrink: 0 }}>
                          <Icon size={16} color={color} />
                        </span>
                        <span style={{ flex: 1, fontSize: 13, color: textMuted }}>{label}</span>
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: textMain }}>{value}</span>
                      </div>
                    ))}
                  </div>
                  {overview && overview.totalTrades === 0 && (
                    <p style={{ margin: '12px 0 0', fontSize: 11.5, color: textMuted }}>
                      Stats appear once you log trades in the dashboard&apos;s position tracker.
                    </p>
                  )}
                </div>

                {/* Account Status */}
                <div style={{ ...cardStyle, padding: '20px 20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: textMain }}>Account Status</h3>
                    <span style={{
                      padding: '4px 12px', borderRadius: 999, fontSize: 11.5, fontWeight: 700,
                      background: p.accountStatus === 'active' ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                      color: p.accountStatus === 'active' ? '#10B981' : '#EF4444',
                    }}>
                      {p.accountStatus === 'active' ? 'Active' : 'Suspended'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                    <span style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(16,185,129,0.12)', display: 'grid', placeContent: 'center', flexShrink: 0 }}>
                      <ShieldCheck size={18} color="#10B981" />
                    </span>
                    <div>
                      <p style={{ margin: 0, fontSize: 12.5, color: textMuted, lineHeight: 1.5 }}>
                        {p.accountStatus === 'active' ? 'Your account is in good standing' : 'Your account is suspended'}
                      </p>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: textMuted }}>
                        Last login: {fmtLastLogin(p.lastLoginAt)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Delete Account confirm modal — no destructive logic wired yet */}
      {showDeleteModal && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowDeleteModal(false); }}
          style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'var(--modal-overlay)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
        >
          <div style={{ ...cardStyle, background: 'var(--modal-bg)', maxWidth: 420, width: '100%', padding: 26, position: 'relative' }}>
            <button onClick={() => setShowDeleteModal(false)} aria-label="Close" style={{ position: 'absolute', top: 14, right: 14, background: 'none', border: 'none', color: textMuted, cursor: 'pointer' }}>
              <X size={17} />
            </button>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 800, color: '#EF4444' }}>Delete Account</h3>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, color: textMuted, lineHeight: 1.55 }}>
              This would permanently remove your account, trades, chats and AI history.
              Account deletion isn&apos;t enabled yet — it will require a confirmation
              flow that hasn&apos;t been built. No action has been taken.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button onClick={() => setShowDeleteModal(false)} style={{ padding: '10px 18px', background: 'var(--input-bg)', border: '1px solid var(--border-primary)', borderRadius: 10, color: textMain, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
