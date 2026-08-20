'use client';
import { useTheme } from '@/context/ThemeContext';
import { Globe, Link2, MessageCircle, Mail, ArrowRight } from 'lucide-react';

const BLUE_BTN = '#277EFF';

export default function Footer() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const cols = [
    { heading: 'Product', links: [
      { label: 'Dashboard',   href: '/dashboard' },
      { label: 'AI Visual',   href: '/ai-visual' },
      { label: 'Market News', href: '/market-news' },
      { label: 'Chat-log',    href: '/chat-log' },
    ] },
    { heading: 'Company', links: [
      { label: 'About Us', href: '#' }, { label: 'Careers', href: '#' },
      { label: 'Blog', href: '#' },     { label: 'Contact', href: '#' },
    ] },
    { heading: 'Support', links: [
      { label: 'Help Center', href: '#' },      { label: 'Guides', href: '#' },
      { label: 'Terms of Service', href: '#' }, { label: 'Privacy Policy', href: '#' },
    ] },
  ];
  const socials = [
    { icon: <Globe size={16} />, href: '#' },
    { icon: <Link2 size={16} />, href: '#' },
    { icon: <MessageCircle size={16} />, href: '#' },
    { icon: <Mail size={16} />, href: '#' },
  ];

  return (
    <footer style={{ background: 'var(--bg-secondary)', borderTop: '1px solid var(--border-primary)', padding: '64px 120px 32px' }}>
      <div style={{ maxWidth: 1280, margin: '0 auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 2fr', gap: 40, marginBottom: 48, flexWrap: 'wrap' }}>
          {/* Brand */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16 }}>
              <img src={isDark ? '/logo.png.png' : '/logo-light.png'} alt="Volnexis" style={{ height: 48, width: 'auto', display: 'block', ...(isDark ? { mixBlendMode: 'screen' } : {}) }} />
              <img src={isDark ? '/logo-text.png.png' : '/logo-text-light.png'} alt="Volnexis" style={{ height: 24, width: 'auto', display: 'block', ...(isDark ? { mixBlendMode: 'screen' } : {}) }} />
            </div>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: '23px', maxWidth: 205, marginBottom: 20 }}>
              AI-powered trading assistant that helps you make smarter decisions in the market.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              {socials.map((s, i) => (
                <a key={i} href={s.href} style={{ width: 32, height: 32, borderRadius: 9999, background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', color: 'var(--text-muted)', transition: 'background 0.2s, color 0.2s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'var(--accent-blue-bg)'; e.currentTarget.style.color = 'var(--accent-blue)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-card-inner)'; e.currentTarget.style.color = 'var(--text-muted)'; }}>{s.icon}</a>
              ))}
            </div>
          </div>

          {/* Link cols */}
          {cols.map(col => (
            <div key={col.heading}>
              <h4 style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 20 }}>{col.heading}</h4>
              {col.links.map(l => (
                <div key={l.label} style={{ marginBottom: 12 }}>
                  <a href={l.href} style={{ fontSize: 14, color: 'var(--text-muted)', textDecoration: 'none', transition: 'color 0.2s' }}
                    onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
                    onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>{l.label}</a>
                </div>
              ))}
            </div>
          ))}

          {/* Newsletter */}
          <div>
            <h4 style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 12 }}>Newsletter</h4>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: '23px', marginBottom: 16 }}>Stay updated with market insights and product updates.</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="email" placeholder="Enter your email"
                style={{ flex: 1, background: 'var(--bg-card-inner)', border: '1px solid var(--border-primary)', borderRadius: 12, padding: '8px 12px', color: 'var(--text-primary)', fontSize: 14, outline: 'none', minWidth: 0 }}
                onFocus={e => e.currentTarget.style.borderColor = BLUE_BTN}
                onBlur={e => e.currentTarget.style.borderColor = 'var(--border-primary)'}
              />
              <button style={{ width: 40, height: 40, flexShrink: 0, background: BLUE_BTN, border: 'none', borderRadius: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ArrowRight size={16} color="#fff" />
              </button>
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--border-primary)', paddingTop: 32, textAlign: 'center' }}>
          <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>&copy; 2026 Volnexis. All Rights Reserved.</span>
        </div>
      </div>
    </footer>
  );
}
