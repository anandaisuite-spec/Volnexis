'use client';

/**
 * /signup — renders the shared AuthCard in its Create Account state.
 * Same honest theme-aware backdrop as /signin (no unauthenticated
 * dashboard exists to show behind the card). The card itself is
 * design-fixed (dark marketing / light form) in both themes.
 */

import AuthCard from '@/components/AuthCard';
import { useTheme } from '@/context/ThemeContext';

export default function SignUpPage() {
  const { theme } = useTheme();
  const isLight = theme === 'light';

  return (
    <div style={{
      minHeight: '100vh',
      background: isLight
        ? 'radial-gradient(1200px 600px at 50% -10%, rgba(124,92,255,0.10), transparent 60%), #EDF1F8'
        : 'radial-gradient(1200px 600px at 50% -10%, rgba(124,92,255,0.08), transparent 60%), #0B0E14',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '96px 32px 40px',
    }}>
      <AuthCard initialMode="signup" />
    </div>
  );
}
