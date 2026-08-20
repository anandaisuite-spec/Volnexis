'use client';

/**
 * LoginModal — thin overlay wrapper around the shared AuthCard.
 * All auth UI/logic lives in AuthCard.jsx (also used by /signin and
 * /signup); this file only supplies the modal chrome: portal, blurred
 * backdrop over the live page behind it, Escape / click-outside /
 * X-button close. Keeps the { onClose, defaultTab } API its callers
 * (Navbar) already use.
 */

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import AuthCard from '@/components/AuthCard';

// No defaultTab fallback here: when a caller doesn't specify one (e.g. the
// generic "Get Started" button), AuthCard's own sign-up-first default applies.
export default function LoginModal({ onClose, defaultTab }) {
  const overlayRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={overlayRef}
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(6, 9, 14, 0.65)',
        backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 32, overflowY: 'auto',
      }}
    >
      <div style={{ position: 'relative', width: '100%', maxWidth: 760, margin: 'auto' }}>
        <button
          onClick={onClose}
          aria-label="Close"
          style={{
            position: 'absolute', top: -14, right: -14, zIndex: 3,
            width: 34, height: 34, borderRadius: '50%',
            background: '#0D111C', border: '2px solid rgba(255,255,255,0.85)',
            color: '#fff', display: 'grid', placeContent: 'center',
            cursor: 'pointer', boxShadow: '0 8px 22px rgba(0,0,0,0.4)',
          }}
        >
          <X size={16} />
        </button>
        <AuthCard initialMode={defaultTab} onSuccess={onClose} />
      </div>
    </div>,
    document.body
  );
}
