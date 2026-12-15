// @vitest-environment jsdom
/** @jsxRuntime automatic @jsxImportSource react */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AcademicYearId, ArchiveRunId } from '@/shared/contracts';
import { LocaleProvider } from '../testing/ui-double';
import type { ArchiveRunView } from '../types';
import type { ApiResult, ArchiveApi } from './api';
import { ArchivePage } from './ArchivePage';

vi.mock('@/shared/ui', () => import('../testing/ui-double'));
afterEach(cleanup);

const LABEL = '၂၀၂၆-၂၀၂၇';
const run = (over: Partial<ArchiveRunView> = {}): ArchiveRunView => ({
  id: ArchiveRunId.parse('11111111-1111-4111-8111-111111111111'),
  academicYearId: AcademicYearId.parse('22222222-2222-4222-8222-222222222222'),
  yearLabel: LABEL,
  state: 'frozen',
  createdAt: '2027-07-01T00:00:00.000Z',
  stateChangedAt: '2027-07-01T00:00:00.000Z',
  failureReason: null,
  backup: null,
  verification: null,
  restoreTest: null,
  retention: null,
  deletion: null,
  ...over,
});
const okR = <T,>(data: T, nextCursor: string | null = null): ApiResult<T> => ({
  ok: true,
  data,
  nextCursor,
});
const failR = (status: number, code: string, message: string): ApiResult<never> => ({
  ok: false,
  status,
  code,
  message,
});
const stub = (over: Partial<ArchiveApi> = {}): ArchiveApi => {
  const x = () => Promise.resolve(okR(run()));
  return {
    listRuns: () => Promise.resolve(okR([run()])),
    getRun: x,
    backup: x,
    verify: x,
    restoreTest: x,
    startRetention: x,
    requestDeletion: () =>
      Promise.resolve(
        okR({
          id: 'd1',
          archiveRunId: run().id,
          state: 'requested' as const,
          requestedAt: 'x',
          approvalValidUntil: null,
          confirmationPhrase: `DELETE ${LABEL}`,
        }),
      ),
    approveDeletion: () => Promise.resolve(okR({} as never)),
    executeDeletion: () => Promise.resolve(okR({} as never)),
    ...over,
  };
};
const wrap = (ui: ReactNode, locale: 'en' | 'my' = 'en') => (
  <LocaleProvider initialLocale={locale}>{ui}</LocaleProvider>
);
const open = async () =>
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(LABEL) }));

describe('ArchivePage', () => {
  it('shows loading, empty, error+retry and permission denied', async () => {
    render(wrap(<ArchivePage api={stub({ listRuns: () => Promise.resolve(okR([])) })} />));
    expect(await screen.findByText('No archived years yet.')).toBeTruthy();
    cleanup();
    const flaky = vi
      .fn()
      .mockResolvedValueOnce(failR(500, 'INTERNAL', 'error.internal'))
      .mockResolvedValue(okR([run()]));
    render(wrap(<ArchivePage api={stub({ listRuns: flaky })} />));
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByText(LABEL)).toBeTruthy();
    cleanup();
    render(
      wrap(
        <ArchivePage
          api={stub({ listRuns: () => Promise.resolve(failR(403, 'FORBIDDEN', 'auth.forbidden')) })}
        />,
      ),
    );
    expect(await screen.findByText('You do not have permission to do that.')).toBeTruthy();
  });

  it('offers only the step that is valid for the state and runs it with an Idempotency-Key', async () => {
    const backup = vi.fn().mockResolvedValue(okR(run({ state: 'verifying' })));
    render(wrap(<ArchivePage api={stub({ backup })} />));
    await open();
    expect(screen.queryByRole('button', { name: 'Run verification' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start backup' }));
    await waitFor(() =>
      expect(backup).toHaveBeenCalledWith(
        '11111111-1111-4111-8111-111111111111',
        expect.stringMatching(/^[0-9a-f-]{36}$/),
      ),
    );
    expect(await screen.findByRole('button', { name: 'Run verification' })).toBeTruthy();
  });

  it('shows the stepper results, failure reason and server errors in plain language', async () => {
    const failed = run({
      state: 'failed',
      failureReason: 'archive.verification_failed',
      verification: { state: 'failed', verifiedAt: '2027-07-02T00:00:00.000Z' },
      backup: {
        attempt: 1,
        database: { state: 'completed', finishedAt: 'x' },
        drive: { state: 'completed', finishedAt: 'x', fileCount: 3, totalBytes: 3000 },
      },
    });
    const backup = vi.fn().mockResolvedValue(failR(409, 'CONFLICT', 'archive.invalid_state'));
    render(
      wrap(<ArchivePage api={stub({ listRuns: () => Promise.resolve(okR([failed])), backup })} />),
    );
    await open();
    expect(screen.getByText('3 files, 2.9 KB')).toBeTruthy();
    expect(screen.getByText('Reason: archive.verification_failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start backup' }));
    expect(await screen.findByText('That step is not available right now.')).toBeTruthy();
  });

  it('deletion request appears only when eligible; approve stays disabled until the exact phrase is typed', async () => {
    const eligible = run({
      state: 'retention_expired',
      verification: { state: 'passed', verifiedAt: 'x' },
      restoreTest: { state: 'passed', testedAt: 'x' },
      retention: {
        startedAt: '2027-07-01T00:00:00.000Z',
        expiresAt: '2027-09-01T00:00:00.000Z',
        state: 'expired',
        eligibleForDeletionRequest: true,
      },
    });
    const pending = {
      ...eligible,
      deletion: { id: 'd1', state: 'requested' as const, approvalValidUntil: null },
    };
    const approveDeletion = vi.fn().mockResolvedValue(okR({}));
    const getRun = vi.fn().mockResolvedValue(okR(pending));
    render(
      wrap(
        <ArchivePage
          api={stub({ listRuns: () => Promise.resolve(okR([eligible])), getRun, approveDeletion })}
        />,
      ),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Request deletion' }));
    const approve = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Approve permanent deletion',
    });
    expect(approve.disabled).toBe(true);
    const input = screen.getByLabelText(/Type DELETE/);
    fireEvent.change(input, { target: { value: 'DELETE' } });
    expect(approve.disabled).toBe(true);
    fireEvent.change(input, { target: { value: `DELETE ${LABEL}` } });
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(approveDeletion).toHaveBeenCalledWith('d1', `DELETE ${LABEL}`));
  });

  it('a non-eligible run (retention still running) never shows a deletion button', async () => {
    const running = run({
      state: 'retention_running',
      retention: {
        startedAt: 'x',
        expiresAt: '2099-01-01T00:00:00.000Z',
        state: 'running',
        eligibleForDeletionRequest: false,
      },
    });
    render(wrap(<ArchivePage api={stub({ listRuns: () => Promise.resolve(okR([running])) })} />));
    await open();
    expect(screen.queryByRole('button', { name: 'Request deletion' })).toBeNull();
  });

  it('execution needs a second inline confirmation and surfaces the re-authentication message', async () => {
    const approved = run({
      state: 'deletion_approved',
      retention: {
        startedAt: 'x',
        expiresAt: 'y',
        state: 'expired',
        eligibleForDeletionRequest: true,
      },
      deletion: { id: 'd1', state: 'approved', approvalValidUntil: '2027-09-10T00:00:00.000Z' },
    });
    const executeDeletion = vi
      .fn()
      .mockResolvedValue(failR(403, 'REAUTH_REQUIRED', 'auth.reauth_required'));
    render(
      wrap(
        <ArchivePage
          api={stub({ listRuns: () => Promise.resolve(okR([approved])), executeDeletion })}
        />,
      ),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(executeDeletion).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(await screen.findByText('Please sign in again, then retry.')).toBeTruthy();
    expect(executeDeletion).toHaveBeenCalledWith('d1');
  });

  it('renders Burmese', async () => {
    render(wrap(<ArchivePage api={stub()} />, 'my'));
    expect(await screen.findByText('သိမ်းဆည်းမှုနှင့် အရန်သိမ်းဆည်းမှု', { selector: 'h1' })).toBeTruthy();
  });
});
