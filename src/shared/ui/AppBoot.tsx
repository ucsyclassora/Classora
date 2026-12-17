'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { warmFeed } from './feed/Feed';
import { visibleNav } from './shell/nav';

/** Preloads the menu pages on entry and reloads after a new deployment. */
export function AppBoot(props: { permissions: Parameters<typeof visibleNav>[0] }) {
  const router = useRouter();
  const { permissions } = props;
  useEffect(() => {
    for (const { href } of visibleNav(permissions)) router.prefetch(href);
    void warmFeed();
  }, [router, permissions]);
  // plain <a> links would reload the whole app (and replay the splash): route them on the client
  useEffect(() => {
    const click = (e: MouseEvent): void => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!(a instanceof HTMLAnchorElement) || a.target || a.hasAttribute('download')) return;
      const url = new URL(a.href);
      if (url.origin !== window.location.origin || url.hash || /^\/(api|auth)\//.test(url.pathname))
        return;
      e.preventDefault();
      router.push(url.pathname + url.search);
    };
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, [router]);
  useEffect(() => {
    let first: string | null = null;
    const check = async (): Promise<void> => {
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version: string };
        if (first === null) first = version;
        // never reload while someone is typing
        else if (version !== first && !document.activeElement?.matches('input, textarea'))
          window.location.reload();
      } catch {
        /* offline */
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    const visible = (): void => void check();
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return null;
}
