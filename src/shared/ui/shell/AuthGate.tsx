/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { classoraApi, type ClassoraApi } from '../../api-client';
import { AppShell } from '../AppShell';
import { BrandLogo } from '../BrandLogo';
import { useLocale } from '../LocaleProvider';
import { AppBoot } from '../AppBoot';
import { FloatingNotepad } from '../notepad/FloatingNotepad';
import { clearNotepadBuffers } from '../notepad/buffer';
import { ErrorState } from '../states';
import { ViewerProvider, type Viewer } from '../viewer';

type Gate =
  | { s: 'loading' }
  | { s: 'error' }
  | { s: 'disabled' }
  | { s: 'leaving' }
  | { s: 'ready'; viewer: Viewer };

const UNREAD_POLL_MS = 60_000;
const redirect = (url: string): void => window.location.replace(url);

let lastViewer: Viewer | null = null; // survives leaving and re-entering the signed-in area

export function Splash() {
  const { t } = useLocale();
  return (
    <div className="cl-splash" role="status">
      <div className="cl-orb">
        <i aria-hidden="true" />
        <BrandLogo variant="splash" />
      </div>
      <span>{t('state.loading')}</span>
    </div>
  );
}

/**
 * Client-side front door of the authenticated area: nothing below renders until GET /me says the account is
 * approved. This is navigation, not security — every page, API route and database policy checks on its own.
 */
export function AuthGate(props: {
  children: ReactNode;
  logoutForm?: ReactNode;
  api?: ClassoraApi;
  navigate?: (url: string) => void;
}) {
  const api = props.api ?? classoraApi;
  const go = props.navigate ?? redirect;
  const path = usePathname();
  const { t } = useLocale();
  const [gate, setGate] = useState<Gate>(() =>
    lastViewer && !props.api ? { s: 'ready', viewer: lastViewer } : { s: 'loading' },
  );
  const [unread, setUnread] = useState(0);

  const load = useCallback(
    async (cached: Viewer | null = null) => {
      setGate(cached ? { s: 'ready', viewer: cached } : { s: 'loading' });
      const me = await api.me();
      try {
        window.sessionStorage.removeItem('cl-viewer');
      } catch {
        /* storage blocked */
      }
      lastViewer = null;
      if (me.ok) {
        if (me.data.accountStatus === 'disabled') setGate({ s: 'disabled' });
        else if (me.data.accountStatus !== 'approved') {
          setGate({ s: 'leaving' });
          go('/accounts/status');
        } else {
          const viewer: Viewer = {
            userId: me.data.profile.id,
            displayName: me.data.profile.displayName,
            role: me.data.role,
            permissions: me.data.permissions,
          };
          clearNotepadBuffers(viewer.userId); // drop anything another account left in this tab
          setGate({ s: 'ready', viewer });
          if (!props.api) lastViewer = viewer;
          try {
            window.sessionStorage.setItem('cl-viewer', JSON.stringify(viewer));
          } catch {
            /* storage blocked */
          }
        }
        return;
      }
      const { code, status } = me.error;
      if (status === 401 || code === 'UNAUTHENTICATED') {
        setGate({ s: 'leaving' });
        go(
          `/auth/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`,
        );
      } else if (code === 'ACCOUNT_DISABLED') setGate({ s: 'disabled' });
      else if (code.startsWith('ACCOUNT_')) {
        setGate({ s: 'leaving' });
        go('/accounts/status');
      } else setGate({ s: 'error' });
    },
    [api, go],
  );

  useEffect(() => {
    // Show the last known screen at once after a full reload, then re-check with the server.
    let cached: Viewer | null = props.api ? null : lastViewer;
    try {
      cached ??= JSON.parse(window.sessionStorage.getItem('cl-viewer') ?? 'null') as Viewer | null;
    } catch {
      /* no cache */
    }
    void load(cached);
    // Runs once per full page load; client navigations keep the same layout instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = gate.s === 'ready';
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const poll = (): void => {
      void api.unreadCount().then((r) => {
        if (live && r.ok) setUnread(r.data.count);
      });
    };
    poll();
    const timer = window.setInterval(poll, UNREAD_POLL_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [api, ready, path]);

  if (gate.s === 'error') return <ErrorState onRetry={() => void load()} />;
  if (gate.s === 'disabled')
    return (
      <div className="cl-splash" role="alert">
        <BrandLogo variant="hero" />
        <p>{t('account.disabled')}</p>
        {props.logoutForm}
      </div>
    );
  if (gate.s !== 'ready') return <Splash />;
  return (
    <ViewerProvider viewer={gate.viewer}>
      <AppShell
        viewer={gate.viewer}
        currentPath={path}
        unreadCount={unread}
        logoutForm={props.logoutForm}
      >
        {props.children}
      </AppShell>
      <AppBoot permissions={gate.viewer.permissions} />
      <FloatingNotepad userId={gate.viewer.userId} api={api} />
    </ViewerProvider>
  );
}
