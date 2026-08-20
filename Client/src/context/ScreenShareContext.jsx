'use client';
import { createContext, useContext, useState, useRef, useCallback } from 'react';

const ScreenShareContext = createContext(null);

export function ScreenShareProvider({ children }) {
  const [isSharing, setIsSharing] = useState(false);
  const [stream,    setStream]    = useState(null);
  const [error,     setError]     = useState(null);
  const streamRef = useRef(null);

  const startScreenShare = useCallback(async () => {
    try {
      setError(null);
      const mediaStream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', cursor: 'always' },
        audio: false,
        selfBrowserSurface:   'exclude',
        surfaceSwitching:     'exclude',
        systemAudio:          'exclude',
        preferCurrentTab:     false,
        monitorTypeSurfaces:  'include',
      });

      mediaStream.getVideoTracks()[0].addEventListener('ended', () => {
        streamRef.current = null;
        setIsSharing(false);
        setStream(null);
      });

      streamRef.current = mediaStream;
      setStream(mediaStream);
      setIsSharing(true);
    } catch (err) {
      if (err.name !== 'NotAllowedError') {
        setError('Screen share failed. Please try again.');
      }
      setIsSharing(false);
      setStream(null);
    }
  }, []);

  const stopScreenShare = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setStream(null);
    setIsSharing(false);
  }, []);

  const dismissError = useCallback(() => setError(null), []);

  // Captures a JPEG frame from the live screen share stream.
  // Uses ImageCapture API (Chrome/Edge) to grab a frame from the live track.
  // Returns a Promise that resolves to a raw base64 string (no data-URL prefix),
  // or null if not sharing / capture not supported.
  const captureFrame = useCallback(async (quality = 0.7) => {
    const ms = streamRef.current;
    if (!ms) return null;
    const track = ms.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') return null;

    try {
      const settings = track.getSettings();
      const w = Math.min(settings.width  || 1280, 1280);
      const h = Math.min(settings.height || 720,  720);

      let blob;

      if (typeof ImageCapture !== 'undefined') {
        // ImageCapture grabs the actual live frame directly from the track.
        const capturer = new ImageCapture(track);
        const bitmap   = await capturer.grabFrame();
        const canvas   = document.createElement('canvas');
        canvas.width   = w;
        canvas.height  = h;
        canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
        blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
      } else {
        // Fallback: find the <video> element already rendering the stream in the DOM
        const videoEl = document.querySelector('video[muted]');
        if (!videoEl || videoEl.readyState < 2) return null;
        const canvas = document.createElement('canvas');
        canvas.width  = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(videoEl, 0, 0, w, h);
        blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
      }

      if (!blob) return null;
      const buf    = await blob.arrayBuffer();
      const bytes  = new Uint8Array(buf);
      let   binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    } catch {
      return null;
    }
  }, []);

  return (
    <ScreenShareContext.Provider value={{ isSharing, stream, error, startScreenShare, stopScreenShare, dismissError, captureFrame }}>
      {children}
    </ScreenShareContext.Provider>
  );
}

export function useScreenShare() {
  const ctx = useContext(ScreenShareContext);
  if (!ctx) throw new Error('useScreenShare must be used inside ScreenShareProvider');
  return ctx;
}
