'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { Sun, Moon, Menu, X, Settings, User, LayoutDashboard, MessageSquare, ChevronRight, LogOut } from 'lucide-react';
import LoginModal from '@/components/LoginModal';

const BLUE_BTN  = '#277EFF';
const BLUE_GLOW = '0px 0px 20px rgba(39,126,255,0.40)';

const links = [
  { label: 'Dashboard',   href: '/dashboard'   },
  { label: 'AI Visual',   href: '/ai-visual'   },
  { label: 'Market News', href: '/market-news' },
  { label: 'Chat-Log',    href: '/chat-log'    },
  { label: 'Pricing',     href: '/pricing'     },
];

export default function Navbar() {
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const isDark = theme === 'dark';
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', fn);
    return () => window.removeEventListener('scroll', fn);
  }, []);

  // Pages with their own full chrome per their mockups render no global navbar.
  if (pathname === '/profile' || pathname === '/ai-visual') return null;

  const cyan = '#22d3ee';
  const navBg = scrolled
    ? (isDark ? 'rgba(11,14,20,0.97)' : 'rgba(248,250,252,0.98)')
    : (isDark ? 'rgba(11,14,20,0.95)' : 'rgba(248,250,252,0.95)');
  const borderColor = isDark ? 'rgba(30,36,51,0.5)' : 'rgba(203,213,225,0.8)';

  return (
    <>
      <style>{`
        .vnx-nav-links { display: flex; align-items: center; gap: 32px; }
        .vnx-nav-hamburger { display: none; }
        @media (max-width: 768px) {
          .vnx-nav-links { display: none !important; }
          .vnx-nav-hamburger { display: block !important; }
        }
        .theme-pill-btn { transition: background 0.3s ease, box-shadow 0.3s ease, border-color 0.3s ease, transform 0.15s ease; }
        .theme-pill-btn:hover { transform: scale(1.08); }
        .pf-menu-row { transition: background 0.15s ease; }
        .pf-menu-row:hover { background: ${isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)'}; }
      `}</style>

      <nav style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200,
        height: 80,
        background: navBg,
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderBottom: `1px solid ${borderColor}`,
        transition: 'background 0.3s, border-color 0.3s',
      }}>
        <div style={{ width: '100%', padding: '0 48px', height: 80, display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center' }}>

          {/* Logo */}
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', flexShrink: 0 }}>
            <img
              src={isDark ? '/logo.png.png' : '/logo-light.png'}
              alt="Volnexis"
              style={{ height: 72, width: 'auto', display: 'block', ...(isDark ? { mixBlendMode: 'screen' } : {}) }}
            />
            <img
              src={isDark ? '/logo-text.png.png' : '/logo-text-light.png'}
              alt="Volnexis"
              style={{ height: 38, width: 'auto', display: 'block', ...(isDark ? { mixBlendMode: 'screen' } : {}) }}
            />
          </Link>

          {/* Center links */}
          <div className="vnx-nav-links">
            {links.map(l => {
              const isActive = pathname === l.href || (l.href !== '/' && pathname.startsWith(l.href));
              return (
                <Link key={l.label} href={l.href} style={{
                  color: isActive ? cyan : (isDark ? '#FFFFFF' : '#000000'),
                  fontSize: 14,
                  fontWeight: isActive ? 700 : 500,
                  textDecoration: 'none',
                  transition: 'color 0.2s',
                }}>
                  {l.label}
                </Link>
              );
            })}
          </div>

          {/* Right controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'flex-end' }}>
            {/* Theme toggle — same simple icon-button style used on /ai-visual */}
            <button
              onClick={toggleTheme}
              className="theme-pill-btn"
              aria-label="Toggle theme"
              title={isDark ? 'Switch to Light' : 'Switch to Dark'}
              style={{
                width: 40, height: 40, borderRadius: '50%', display: 'grid', placeContent: 'center',
                border: isDark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.10)',
                background: 'transparent', cursor: 'pointer', flexShrink: 0,
                color: isDark ? 'rgba(160,180,255,0.9)' : 'rgba(100,110,130,0.85)',
              }}
            >
              {isDark ? <Moon size={17} /> : <Sun size={17} />}
            </button>

            {/* Get Started / Profile */}
            {user ? (
              <div style={{ position: 'relative' }}>
                <div
                  title={user.name}
                  onClick={() => setShowProfileMenu(v => !v)}
                  style={{
                    width: 38, height: 38, borderRadius: '50%',
                    background: BLUE_BTN, color: '#fff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontWeight: 700, fontSize: 15, cursor: 'pointer',
                    boxShadow: BLUE_GLOW, userSelect: 'none', flexShrink: 0,
                  }}
                >
                  {user.name?.charAt(0).toUpperCase()}
                </div>
                {showProfileMenu && (
                  <div style={{
                    position: 'absolute', right: 0, top: 48,
                    background: isDark ? '#14161C' : '#ffffff',
                    border: `1px solid ${isDark ? '#262A33' : '#e0e0e0'}`,
                    borderRadius: 14, padding: 0, minWidth: 250,
                    boxShadow: '0 12px 40px rgba(0,0,0,0.28)', zIndex: 300, overflow: 'hidden',
                  }}>
                    {/* Header: name + email + settings gear */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '14px 16px 12px' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: isDark ? '#F1F5F9' : '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {user.name}
                        </div>
                        <div style={{ fontSize: 12.5, color: isDark ? '#8B95A5' : '#64748b', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {user.email}
                        </div>
                      </div>
                      <Link
                        href="/profile"
                        onClick={() => setShowProfileMenu(false)}
                        aria-label="Settings"
                        style={{
                          width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
                          display: 'grid', placeContent: 'center',
                          background: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)',
                          color: isDark ? '#8B95A5' : '#64748b',
                        }}
                      >
                        <Settings size={15} />
                      </Link>
                    </div>

                    <div style={{ borderTop: `1px solid ${isDark ? '#1F2937' : '#f0f0f0'}` }} />

                    {/* Real, currently-working destinations — icon + label + chevron rows */}
                    {[
                      { label: 'My Profile', Icon: User,            href: '/profile'   },
                      { label: 'Dashboard',   Icon: LayoutDashboard, href: '/dashboard' },
                      { label: 'Chat-Log',    Icon: MessageSquare,   href: '/chat-log'  },
                    ].map(({ label, Icon, href }) => (
                      <Link
                        key={label}
                        href={href}
                        onClick={() => setShowProfileMenu(false)}
                        className="pf-menu-row"
                        style={{
                          display: 'flex', alignItems: 'center', gap: 12,
                          padding: '11px 16px', textDecoration: 'none',
                          color: isDark ? '#F1F5F9' : '#0f172a',
                        }}
                      >
                        <Icon size={17} color={isDark ? '#8B95A5' : '#64748b'} />
                        <span style={{ fontSize: 14, fontWeight: 500, flex: 1 }}>{label}</span>
                        <ChevronRight size={15} color={isDark ? '#4B5563' : '#94a3b8'} />
                      </Link>
                    ))}

                    <div style={{ borderTop: `1px solid ${isDark ? '#1F2937' : '#f0f0f0'}` }} />

                    {/* Theme toggle + Log out, pinned at the bottom */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px' }}>
                      <button
                        onClick={toggleTheme}
                        aria-label="Toggle theme"
                        style={{
                          width: 32, height: 32, borderRadius: '50%', display: 'grid', placeContent: 'center',
                          border: isDark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.10)',
                          background: 'transparent', cursor: 'pointer',
                          color: isDark ? 'rgba(160,180,255,0.9)' : 'rgba(100,110,130,0.85)',
                        }}
                      >
                        {isDark ? <Moon size={15} /> : <Sun size={15} />}
                      </button>
                      <button
                        onClick={() => { setShowProfileMenu(false); logout(); }}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626', fontSize: 13.5, fontWeight: 700 }}
                      >
                        <LogOut size={14} /> Log out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => setShowLogin(true)}
                style={{
                  background: 'linear-gradient(135deg, #0ea5e9 0%, #22d3ee 100%)',
                  color: '#fff',
                  padding: '9px 22px', borderRadius: 24,
                  fontSize: 14, fontWeight: 600, border: 'none', cursor: 'pointer',
                  letterSpacing: '0.01em', whiteSpace: 'nowrap',
                  transition: 'opacity 0.2s',
                }}
                onMouseEnter={e => e.currentTarget.style.opacity = '0.85'}
                onMouseLeave={e => e.currentTarget.style.opacity = '1'}
              >Get Started</button>
            )}

            {/* Hamburger */}
            <button
              onClick={() => setOpen(o => !o)}
              className="vnx-nav-hamburger"
              style={{ background: 'none', border: 'none', color: isDark ? '#e6edf3' : '#0f172a', cursor: 'pointer', padding: 4 }}
            >
              {open ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {/* Mobile dropdown */}
        {open && (
          <div style={{
            background: isDark ? '#0B0E14' : '#f8fafc',
            borderTop: `1px solid ${borderColor}`,
            padding: '16px 24px 24px',
          }}>
            {links.map(l => {
              const isActive = pathname === l.href || (l.href !== '/' && pathname.startsWith(l.href));
              return (
                <Link key={l.label} href={l.href} onClick={() => setOpen(false)} style={{
                  display: 'block', padding: '13px 0',
                  color: isActive ? cyan : (isDark ? '#FFFFFF' : '#000000'),
                  fontSize: 16, textDecoration: 'none',
                  borderBottom: `1px solid ${isDark ? '#1F2937' : '#e5e7eb'}`,
                  fontWeight: isActive ? 700 : 400,
                }}>{l.label}</Link>
              );
            })}
            {user ? (
              <button
                onClick={() => { setOpen(false); logout(); }}
                style={{
                  display: 'block', width: '100%', marginTop: 16,
                  background: '#dc2626', color: '#fff', padding: '13px 0',
                  borderRadius: 9999, textAlign: 'center', fontWeight: 600,
                  border: 'none', cursor: 'pointer',
                }}
              >Logout</button>
            ) : (
              <button
                onClick={() => { setOpen(false); setShowLogin(true); }}
                style={{
                  display: 'block', width: '100%', marginTop: 16,
                  background: BLUE_BTN, color: '#fff', padding: '13px 0',
                  borderRadius: 9999, textAlign: 'center', fontWeight: 600,
                  border: 'none', cursor: 'pointer', boxShadow: BLUE_GLOW,
                }}
              >Get Started</button>
            )}
          </div>
        )}
      </nav>

      {showLogin && <LoginModal onClose={() => setShowLogin(false)} />}
    </>
  );
}
