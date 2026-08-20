'use client';
import { useTheme } from '@/context/ThemeContext';

export default function PricingPage() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <div style={{
      minHeight: '100vh',
      background: isDark ? '#000000' : '#ffffff',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'column',
      gap: 16,
      padding: '80px 24px',
    }}>
      <p style={{
        fontSize: 13,
        fontWeight: 600,
        letterSpacing: '0.18em',
        textTransform: 'uppercase',
        color: isDark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)',
        margin: 0,
      }}>Pricing</p>

      <h1 style={{
        fontSize: 'clamp(48px, 8vw, 96px)',
        fontWeight: 800,
        letterSpacing: '-0.04em',
        color: isDark ? '#ffffff' : '#000000',
        margin: 0,
        lineHeight: 1,
      }}>Coming Soon</h1>

      <p style={{
        fontSize: 16,
        color: isDark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)',
        margin: 0,
        marginTop: 8,
      }}>We&apos;re working on something great. Stay tuned.</p>
    </div>
  );
}
