/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useEffect } from 'react';

/** Registers /sw.js (logo files only) in production. Failure is silent: the logo then simply loads from the network/HTTP cache. */
export function BrandCache() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);
  return null;
}
