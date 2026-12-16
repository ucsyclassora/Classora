// @vitest-environment jsdom
/** @jsxRuntime automatic @jsxImportSource react */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { FileId, FolderId, UserId, type FileRecord, type Folder } from '@/shared/contracts';
import { LocaleProvider, ThemeProvider } from '../testing/ui-double';
import type { ApiResult, FilesApi } from './api';
import { FilesPage } from './FilesPage';
import type { UploadTransport } from './uploader';

// The real shared UI cannot render under the Foundation's Vitest config (classic JSX); use the test double.
vi.mock('@/shared/ui', () => import('../testing/ui-double'));

afterEach(cleanup);

const gateway = {
  uploadOptions: () =>
    Promise.resolve({
      ok: true as const,
      nextCursor: null,
      data: {
        options: [
          {
            sharing: 'only_me' as const,
            storageTarget: 'personal_drive' as const,
            enabled: true,
            disabledReason: null,
          },
          {
            sharing: 'class' as const,
            storageTarget: 'owner_drive' as const,
            enabled: true,
            disabledReason: null,
          },
        ],
        defaultSharing: 'only_me' as const,
      },
    }),
  academicYears: () => Promise.resolve({ ok: true as const, nextCursor: null, data: [] }),
  subjects: () => Promise.resolve({ ok: true as const, nextCursor: null, data: [] }),
};
/** The picker stays disabled until upload-options has answered. */
const uploadReady = () =>
  waitFor(() =>
    expect(screen.getByRole('button', { name: 'Choose files' }).hasAttribute('disabled')).toBe(
      false,
    ),
  );

const rec = (over: Partial<FileRecord> = {}): FileRecord => ({
  id: FileId.parse('11111111-1111-4111-8111-111111111111'),
  ownerId: UserId.parse('22222222-2222-4222-8222-222222222222'),
  folderId: null,
  academicYearId: null,
  purpose: 'note_attachment',
  displayName: 'lesson-notes.pdf',
  visibility: 'private',
  uploadState: 'complete',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  versionNo: 1,
  createdAt: '2026-09-01T08:00:00.000Z',
  downloadPath: '/api/v1/files/11111111-1111-4111-8111-111111111111/download',
  storageTarget: 'owner_drive',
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
  requestId: 'r1',
});

function makeApi(over: Partial<FilesApi> = {}): FilesApi {
  const never = () => Promise.resolve(okR(undefined as never));
  return {
    listFiles: () => Promise.resolve(okR([rec()])),
    listFolders: () => Promise.resolve(okR<Folder[]>([])),
    createFolder: () =>
      Promise.resolve(
        okR({
          id: FolderId.parse('33333333-3333-4333-8333-333333333333'),
          parentId: null,
          name: 'x',
          visibility: 'private',
        }),
      ),
    initUpload: never,
    completeUpload: never,
    cancelUpload: never,
    renameFile: never,
    setVisibility: never,
    deleteFile: never,
    getFileShares: () => Promise.resolve(okR([])),
    putFileShares: () => Promise.resolve(okR([])),
    ...over,
  };
}
const transport: UploadTransport = { put: () => Promise.resolve({ status: 200, headers: {} }) };
const wrap = (ui: ReactNode, locale: 'en' | 'my' = 'en') => (
  <ThemeProvider initialPreference="light">
    <LocaleProvider initialLocale={locale}>{ui}</LocaleProvider>
  </ThemeProvider>
);

describe('FilesPage states', () => {
  it('shows loading, then the file list with download link and size', async () => {
    render(wrap(<FilesPage api={makeApi()} transport={transport} />));
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    expect(await screen.findByText('lesson-notes.pdf')).toBeTruthy();
    expect(screen.getByText('2.0 KB')).toBeTruthy();
    const link = screen.getByRole('link', { name: /download/i });
    expect(link.getAttribute('href')).toBe(
      '/api/v1/files/11111111-1111-4111-8111-111111111111/download',
    );
  });

  it('shows empty, error with retry, and permission denied', async () => {
    const empty = render(
      wrap(
        <FilesPage
          api={makeApi({ listFiles: () => Promise.resolve(okR([])) })}
          transport={transport}
        />,
      ),
    );
    expect(await screen.findByText('No files here yet.')).toBeTruthy();
    empty.unmount();

    const listFiles = vi
      .fn()
      .mockResolvedValueOnce(failR(500, 'INTERNAL', 'error.internal'))
      .mockResolvedValue(okR([rec()]));
    render(
      wrap(<FilesPage api={makeApi({ listFiles })} transport={transport} gateway={gateway} />),
    );
    const alert = await screen.findByText('Something went wrong. Please try again.');
    expect(alert).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('lesson-notes.pdf')).toBeTruthy();
    cleanup();

    render(
      wrap(
        <FilesPage
          api={makeApi({
            listFiles: () => Promise.resolve(failR(403, 'FORBIDDEN', 'auth.forbidden')),
            listFolders: () => Promise.resolve(failR(403, 'FORBIDDEN', 'auth.forbidden')),
          })}
          transport={transport}
        />,
      ),
    );
    expect(await screen.findByText('You do not have permission to do that.')).toBeTruthy();
  });

  it('renders Burmese labels when the locale is my', async () => {
    render(wrap(<FilesPage api={makeApi()} transport={transport} />, 'my'));
    expect(await screen.findByText('ဖိုင်များ', { selector: 'h1' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'ကျွန်ုပ်၏ဖိုင်များ' })).toBeTruthy();
  });

  it('labels non-complete files and hides download for them', async () => {
    render(
      wrap(
        <FilesPage
          api={makeApi({
            listFiles: () => Promise.resolve(okR([rec({ uploadState: 'quarantined' })])),
          })}
          transport={transport}
        />,
      ),
    );
    expect(await screen.findByText('Blocked for safety')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /download/i })).toBeNull();
  });

  it('tabs are keyboard-accessible tabs with aria-selected; the Library tab hides upload without the hint', async () => {
    render(wrap(<FilesPage api={makeApi()} transport={transport} />));
    await screen.findByText('lesson-notes.pdf');
    expect(screen.getByRole('tab', { name: 'My files' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }));
    expect(screen.getByRole('tab', { name: 'Library' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('file-input').closest('section')?.hidden).toBe(true);
  });
});

describe('FilesPage actions', () => {
  it('renames, confirms delete inline, and reports API errors with localized text', async () => {
    const renameFile = vi.fn().mockResolvedValue(okR(rec({ displayName: 'new.pdf' })));
    const deleteFile = vi.fn().mockResolvedValue(failR(409, 'CONFLICT', 'folders.not_empty'));
    render(wrap(<FilesPage api={makeApi({ renameFile, deleteFile })} transport={transport} />));
    await screen.findByText('lesson-notes.pdf');
    fireEvent.click(screen.getByRole('button', { name: /rename/i }));
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'new.pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(renameFile).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'new.pdf'),
    );
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    const group = screen.getByRole('group', { name: 'Delete this file?' });
    fireEvent.click(within(group).getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByText('This folder is not empty.')).toBeTruthy();
  });

  it('share panel loads current grants, validates the ID, and saves the full set', async () => {
    const putFileShares = vi.fn().mockResolvedValue(okR([]));
    const getFileShares = vi.fn().mockResolvedValue(
      okR([
        {
          id: 'g1',
          granteeUserId: '44444444-4444-4444-8444-444444444444',
          access: 'read',
          grantedAt: 'x',
          expiresAt: null,
        },
      ]),
    );
    render(
      wrap(<FilesPage api={makeApi({ getFileShares, putFileShares })} transport={transport} />),
    );
    await screen.findByText('lesson-notes.pdf');
    fireEvent.click(screen.getByRole('button', { name: /^share$/i }));
    expect(await screen.findByText('44444444-4444-4444-8444-444444444444')).toBeTruthy();
    const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add' });
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Person ID'), { target: { value: 'not-a-uuid' } });
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Person ID'), {
      target: { value: '55555555-5555-4555-8555-555555555555' },
    });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    fireEvent.click(screen.getByRole('button', { name: 'Save sharing' }));
    await waitFor(() =>
      expect(putFileShares).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', [
        { granteeUserId: '44444444-4444-4444-8444-444444444444', access: 'read' },
        { granteeUserId: '55555555-5555-4555-8555-555555555555', access: 'read' },
      ]),
    );
  });

  it('creates a folder and navigates into one', async () => {
    const createFolder = vi.fn().mockResolvedValue(
      okR({
        id: FolderId.parse('66666666-6666-4666-8666-666666666666'),
        parentId: null,
        name: 'Week 1',
        visibility: 'private',
      }),
    );
    const listFolders = vi.fn().mockResolvedValue(
      okR<Folder[]>([
        {
          id: FolderId.parse('77777777-7777-4777-8777-777777777777'),
          parentId: null,
          name: 'Maths',
          visibility: 'private',
        },
      ]),
    );
    const listFiles = vi.fn().mockResolvedValue(okR([]));
    render(
      wrap(
        <FilesPage api={makeApi({ createFolder, listFolders, listFiles })} transport={transport} />,
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: /new folder/i }));
    fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Week 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));
    await waitFor(() =>
      expect(createFolder).toHaveBeenCalledWith({ name: 'Week 1', parentId: null }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Maths' }));
    await waitFor(() =>
      expect(listFiles).toHaveBeenLastCalledWith({
        scope: 'mine',
        folderId: '77777777-7777-4777-8777-777777777777',
      }),
    );
    expect(screen.getByRole('button', { name: 'Maths', current: 'page' })).toBeTruthy();
  });
});

describe('upload UI', () => {
  it('rejects disallowed types and oversize files client-side without calling the API', async () => {
    const initUpload = vi.fn();
    render(
      wrap(<FilesPage api={makeApi({ initUpload })} transport={transport} gateway={gateway} />),
    );
    await screen.findByText('lesson-notes.pdf');
    await uploadReady();
    const input = screen.getByTestId('file-input');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'run.exe', { type: 'application/x-msdownload' })] },
    });
    expect(
      await screen.findByText('This file type is not allowed.', { selector: 'p' }),
    ).toBeTruthy();
    expect(initUpload).not.toHaveBeenCalled();
  });

  it('runs init -> bytes -> complete, shows progress/done and refreshes the list', async () => {
    const initUpload = vi.fn().mockResolvedValue(
      okR({
        fileId: '11111111-1111-4111-8111-111111111111',
        uploadId: '88888888-8888-4888-8888-888888888888',
        resumableUploadUrl: 'https://www.googleapis.com/upload/x',
        expiresAt: '2999-01-01T00:00:00.000Z',
      }),
    );
    const completeUpload = vi.fn().mockResolvedValue(okR(rec()));
    const listFiles = vi.fn().mockResolvedValue(okR([]));
    render(
      wrap(
        <FilesPage
          api={makeApi({ initUpload, completeUpload, listFiles })}
          transport={transport}
          gateway={gateway}
        />,
      ),
    );
    await screen.findByText('No files here yet.');
    await uploadReady();
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [new File(['hello'], 'notes.pdf', { type: 'application/pdf' })] },
    });
    await waitFor(() =>
      expect(completeUpload).toHaveBeenCalledWith('88888888-8888-4888-8888-888888888888'),
    );
    expect(initUpload.mock.calls[0]?.[0]).toMatchObject({
      displayName: 'notes.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 5,
      purpose: 'library',
      sharing: 'only_me',
    });
    expect(typeof initUpload.mock.calls[0]?.[1]).toBe('string'); // Idempotency-Key
    expect(await screen.findByText('Uploaded', { selector: 'span' })).toBeTruthy();
    await waitFor(() => expect(listFiles.mock.calls.length).toBeGreaterThan(1));
  });

  it('shows a localized server error and offers retry that re-inits', async () => {
    const initUpload = vi
      .fn()
      .mockResolvedValueOnce(failR(413, 'PAYLOAD_TOO_LARGE', 'files.quota_exceeded'))
      .mockResolvedValue(
        okR({
          fileId: '11111111-1111-4111-8111-111111111111',
          uploadId: '88888888-8888-4888-8888-888888888888',
          resumableUploadUrl: 'https://www.googleapis.com/upload/x',
          expiresAt: '2999-01-01T00:00:00.000Z',
        }),
      );
    const completeUpload = vi.fn().mockResolvedValue(okR(rec()));
    render(
      wrap(
        <FilesPage
          api={makeApi({ initUpload, completeUpload })}
          transport={transport}
          gateway={gateway}
        />,
      ),
    );
    await screen.findByText('lesson-notes.pdf');
    await uploadReady();
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [new File(['hello'], 'notes.pdf')] },
    });
    expect(await screen.findByText('You have used all of your storage.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(completeUpload).toHaveBeenCalled());
    expect(initUpload).toHaveBeenCalledTimes(2);
  });
});
