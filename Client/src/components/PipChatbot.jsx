'use client';

import { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';

export default function PipChatbot({ isOpen, onClose, children }) {
  const [pipWindow, setPipWindow] = useState(null);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      if (pipWindow) {
        pipWindow.close();
        setPipWindow(null);
        containerRef.current = null;
      }
      return;
    }

    if (!('documentPictureInPicture' in window)) {
      alert('Floating chat requires Chrome 116+ or Edge 116+. Please update your browser.');
      onClose();
      return;
    }

    const openPip = async () => {
      try {
        const win = await window.documentPictureInPicture.requestWindow({
          width: 380,
          height: 600,
          disallowReturnToOpener: false,
        });

        // Copy all styles so theme works inside PiP
        [...document.styleSheets].forEach((sheet) => {
          try {
            const css = [...sheet.cssRules].map((r) => r.cssText).join('');
            const style = win.document.createElement('style');
            style.textContent = css;
            win.document.head.appendChild(style);
          } catch {
            if (sheet.href) {
              const link = win.document.createElement('link');
              link.rel = 'stylesheet';
              link.href = sheet.href;
              win.document.head.appendChild(link);
            }
          }
        });

        win.document.documentElement.classList.add('dark');
        win.document.documentElement.style.cssText = `
          width: 100%;
          height: 100%;
          margin: 0;
          padding: 0;
          overflow: hidden;
          box-sizing: border-box;
        `;
        win.document.body.style.cssText = `
          width: 100%;
          height: 100%;
          margin: 0;
          padding: 0;
          overflow: hidden;
          background: #0d1117;
          box-sizing: border-box;
        `;

        const container = win.document.createElement('div');
        container.id = 'pip-root';
        container.style.cssText = `
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
        `;
        win.document.body.appendChild(container);

        containerRef.current = container;
        setPipWindow(win);

        win.addEventListener('pagehide', () => {
          containerRef.current = null;
          setPipWindow(null);
          onClose();
        });

      } catch (err) {
        console.error('[PiP] Failed to open:', err.message);
        onClose();
      }
    };

    openPip();
  }, [isOpen]);

  if (!pipWindow || !containerRef.current) return null;
  return ReactDOM.createPortal(children, containerRef.current);
}
