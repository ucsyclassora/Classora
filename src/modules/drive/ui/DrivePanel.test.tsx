// @vitest-environment jsdom
/** @jsxRuntime automatic @jsxImportSource react */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LocaleProvider } from '../testing/ui-double';
import { DrivePanel } from './DrivePanel';
import type { DriveStatusDto } from '../types';

vi.mock('@/shared/ui', () => import('../testing/ui-double'));
afterEach(cleanup);

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const status = (over: Partial<DriveStatusDto> = {}): DriveStatusDto => ({
  configuration: 'configured',
  connection: 'none',
  accountLabel: null,
  connectedAt: null,
  ...over,
});
const wrap = (ui: ReactNode, locale: 'en' | 'my' = 'en') => (
  <LocaleProvider initialLocale={locale}>{ui}</LocaleProvider>
);

describe('DrivePanel', () => {
  it('shows the disabled state without a connect button', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(json(200, { data: status({ configuration: 'disabled' }) }));
    render(wrap(<DrivePanel fetchFn={fetchFn} />));
    expect(await screen.findByText(/Not set up/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /connect/i })).toBeNull();
  });

  it('connect re-authenticates server-side and navigates to the Google URL; errors are localized', async () => {
    const navigate = vi.fn();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json(200, { data: status() }))
      .mockResolvedValueOnce(
        json(403, { error: { code: 'REAUTH_REQUIRED', message: 'auth.reauth_required' } }),
      )
      .mockResolvedValueOnce(
        json(200, {
          data: { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' },
        }),
      );
    render(wrap(<DrivePanel fetchFn={fetchFn} navigate={navigate} />));
    const btn = await screen.findByRole('button', { name: 'Connect Google Drive' });
    fireEvent.click(btn);
    expect(await screen.findByText('Please sign in again, then retry.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google Drive' }));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1'),
    );
    expect(fetchFn.mock.calls[1]?.[0]).toBe('/api/v1/drive/connect/start');
    expect(fetchFn.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' });
  });

  it('active: shows the account, never any token, and disconnect needs an inline confirmation', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        json(200, {
          data: status({
            connection: 'active',
            accountLabel: 'School Drive',
            connectedAt: '2026-09-01T08:00:00.000Z',
          }),
        }),
      )
      .mockResolvedValueOnce(json(200, { data: status() }));
    render(wrap(<DrivePanel fetchFn={fetchFn} />));
    expect(await screen.findByText(/School Drive/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/token|secret/i);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(fetchFn).toHaveBeenCalledTimes(1); // nothing happened yet
    fireEvent.click(screen.getByRole('button', { name: 'Yes, disconnect' }));
    expect(await screen.findByText('Not connected.')).toBeTruthy();
  });

  it('error state offers reconnect; non-Owners see permission denied; failures offer retry', async () => {
    render(
      wrap(
        <DrivePanel
          fetchFn={vi.fn().mockResolvedValue(json(200, { data: status({ connection: 'error' }) }))}
        />,
      ),
    );
    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeTruthy();
    cleanup();
    render(
      wrap(
        <DrivePanel
          fetchFn={vi
            .fn()
            .mockResolvedValue(
              json(403, { error: { code: 'FORBIDDEN', message: 'auth.forbidden' } }),
            )}
        />,
      ),
    );
    expect(await screen.findByText('Only the Owner can manage cloud storage.')).toBeTruthy();
    cleanup();
    const flaky = vi
      .fn()
      .mockResolvedValueOnce(json(500, { error: { code: 'INTERNAL', message: 'error.internal' } }))
      .mockResolvedValue(json(200, { data: status() }));
    render(wrap(<DrivePanel fetchFn={flaky} />));
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Not connected.')).toBeTruthy();
  });

  it('shows the callback result from a fixed vocabulary only and renders Burmese', async () => {
    // A Response body can be read once: return a fresh one per call.
    const fetchFn = vi
      .fn()
      .mockImplementation(() => Promise.resolve(json(200, { data: status() })));
    render(wrap(<DrivePanel fetchFn={fetchFn} result="error_denied" />));
    expect(await screen.findByText('Access was not granted. Nothing was connected.')).toBeTruthy();
    cleanup();
    render(wrap(<DrivePanel fetchFn={fetchFn} result="<img src=x onerror=alert(1)>" />));
    await screen.findByText('Not connected.');
    expect(document.body.innerHTML).not.toContain('onerror');
    cleanup();
    render(wrap(<DrivePanel fetchFn={fetchFn} />, 'my'));
    expect(await screen.findByText('Cloud သိုလှောင်မှု (Google Drive)', { selector: 'h1' })).toBeTruthy();
  });
});
