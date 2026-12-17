'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const POLL_MS = 5_000;

interface MeEnvelope {
  ok?: boolean;
  data?: { accountStatus?: string };
  error?: { code?: string };
}

/**
 * Keeps a pending account's page waiting: asks the server for the account status and enters the classroom as soon
 * as it is approved. Display only; the server and RLS still decide what the account may open.
 */
export function ApprovalWatcher() {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      if (stopped || busy) return;
      clearTimeout(timer);
      busy = true;
      try {
        if (document.visibilityState === 'visible') {
          const response = await fetch('/api/v1/me', {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          const body = (await response.json()) as MeEnvelope;
          const status = body.data?.accountStatus;
          if (stopped) return;
          if (body.ok === true && status === 'approved') {
            stopped = true;
            // Full load, so the app shell and navigation are built for the approved account.
            window.location.replace('/');
            return;
          }
          if (body.ok === true && status !== undefined && status !== 'pending') router.refresh();
          if (body.error?.code === 'ACCOUNT_DISABLED' || body.error?.code === 'UNAUTHENTICATED') {
            stopped = true;
            window.location.replace('/auth/login');
            return;
          }
        }
      } catch {
        // Offline or a brief server error: try again on the next tick.
      } finally {
        busy = false;
      }
      if (!stopped) timer = setTimeout(() => void check(), POLL_MS);
    };

    const wake = () => void check();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    timer = setTimeout(() => void check(), POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [router]);

  return null;
}
