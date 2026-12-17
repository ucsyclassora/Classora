/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FilePurpose, FileRecord, Folder } from '@/shared/contracts';
import { formatInstant } from '@/shared/i18n';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PermissionDenied,
  SuccessToast,
  useLocale,
} from '@/shared/ui';
import { createFilesApi, type ApiResult, type FilesApi } from './api';
import { formatBytes } from './format';
import { DownloadIcon, EditIcon, FileIcon, FolderIcon, ShareIcon, TrashIcon } from './icons';
import { createFilesT, errorText, type FilesT } from './messages';
import { createXhrTransport, type UploadTransport } from './uploader';
import { UploadBox, type UploadGateway } from './UploadBox';
import styles from './files.module.css';

type Tab = 'mine' | 'library' | 'shared';
type Crumb = { readonly id: string | undefined; readonly name: string };

export interface FilesPageProps {
  /** Injectable for tests / alternative wiring. Defaults to the same-origin `/api/v1` client. */
  readonly api?: FilesApi;
  readonly transport?: UploadTransport;
  /** Purpose used for uploads made from the "My files" tab (see OPEN_ITEMS: no `personal` purpose exists yet). */
  readonly myFilesPurpose?: FilePurpose;
  /** UX hint only: shows the upload panel on the Library tab. The server still enforces `files.manage_library`. */
  readonly canManageLibrary?: boolean;
  readonly academicYearId?: string;
  /** Upload options and subject list. Defaults to the shared typed client. */
  readonly gateway?: UploadGateway;
}

type Load<T> =
  | { readonly state: 'loading' }
  | { readonly state: 'denied' }
  | { readonly state: 'error'; readonly key: string }
  | { readonly state: 'ready'; readonly data: T; readonly nextCursor: string | null };

function toLoad<T>(r: ApiResult<T>): Load<T> {
  if (r.ok) return { state: 'ready', data: r.data, nextCursor: r.nextCursor };
  return r.status === 403
    ? { state: 'denied' }
    : { state: 'error', key: r.code === 'NETWORK' ? 'network' : r.message };
}

export function FilesPage(props: FilesPageProps) {
  const { locale } = useLocale();
  const t = useMemo(() => createFilesT(locale), [locale]);
  const api = useMemo(() => props.api ?? createFilesApi(), [props.api]);
  const transport = useMemo(() => props.transport ?? createXhrTransport(), [props.transport]);

  const [tab, setTab] = useState<Tab>('mine');
  const [path, setPath] = useState<readonly Crumb[]>([{ id: undefined, name: '' }]);
  const folderId = path[path.length - 1]?.id;
  const [files, setFiles] = useState<Load<FileRecord[]>>({ state: 'loading' });
  const [folders, setFolders] = useState<Load<Folder[]>>({ state: 'loading' });
  const [toast, setToast] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);
  useEffect(() => () => void (toastTimer.current !== null && clearTimeout(toastTimer.current)), []);

  const lastQuery = useRef('');
  useEffect(() => {
    let cancelled = false;
    // Keep the current rows on screen while refreshing after an action; only a tab/folder change shows loading.
    const query = `${tab}|${folderId ?? ''}`;
    if (lastQuery.current !== query) {
      lastQuery.current = query;
      setFiles({ state: 'loading' });
      setFolders({ state: 'loading' });
    }
    void api.listFiles({ scope: tab, folderId }).then((r) => !cancelled && setFiles(toLoad(r)));
    void api.listFolders({ parentId: folderId }).then((r) => !cancelled && setFolders(toLoad(r)));
    return () => {
      cancelled = true;
    };
  }, [api, tab, folderId, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const purpose: FilePurpose = tab === 'library' ? 'library' : (props.myFilesPurpose ?? 'library');
  const canUpload = tab === 'mine' || (tab === 'library' && props.canManageLibrary === true);
  const onUploaded = useCallback(() => {
    showToast(t('files.toast.uploaded'));
    reload();
  }, [showToast, t, reload]);

  const denied = files.state === 'denied' && folders.state === 'denied';

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>{t('files.title')}</h1>
        <div className={styles.tabs} role="tablist" aria-label={t('files.title')}>
          {(['mine', 'library', 'shared'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`files-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="files-panel"
              className={styles.tab}
              onClick={() => {
                setTab(id);
                setPath([{ id: undefined, name: '' }]);
              }}
            >
              {t(`files.tab.${id}`)}
            </button>
          ))}
        </div>
      </div>

      <section
        className={styles.card}
        aria-labelledby="files-upload-h"
        hidden={!canUpload || denied}
      >
        <h2 id="files-upload-h" className={styles.title} style={{ fontSize: '1.1rem' }}>
          {t('files.upload.title')}
        </h2>
        <UploadBox
          api={api}
          transport={transport}
          gateway={props.gateway}
          purpose={purpose}
          folderId={folderId}
          academicYearId={props.academicYearId}
          onUploaded={onUploaded}
        />
      </section>

      <div
        role="tabpanel"
        id="files-panel"
        aria-labelledby={`files-tab-${tab}`}
        className={styles.page}
      >
        {denied ? (
          <PermissionDenied message={t('err.auth.forbidden')} />
        ) : (
          <>
            {path.length > 1 ? (
              <nav aria-label={t('files.folders')}>
                <ol className={styles.crumbs}>
                  {path.map((c, i) => (
                    <li key={c.id ?? 'root'}>
                      {i > 0 ? <span aria-hidden="true">/ </span> : null}
                      <button
                        type="button"
                        className={styles.crumb}
                        aria-current={i === path.length - 1 ? 'page' : undefined}
                        onClick={() => setPath(path.slice(0, i + 1))}
                      >
                        {c.id === undefined ? t('files.root') : c.name}
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
            ) : null}

            <section className={styles.card} aria-labelledby="files-folders-h">
              <div className={styles.header}>
                <h2 id="files-folders-h" className={styles.title} style={{ fontSize: '1.1rem' }}>
                  {t('files.folders')}
                </h2>
                {tab !== 'shared' ? (
                  <NewFolder
                    t={t}
                    api={api}
                    parentId={folderId}
                    onCreated={() => {
                      showToast(t('files.toast.folderCreated'));
                      reload();
                    }}
                  />
                ) : null}
              </div>
              {folders.state === 'loading' ? <LoadingState /> : null}
              {folders.state === 'error' ? (
                <ErrorState message={errorText(t, folders.key)} onRetry={reload} />
              ) : null}
              {folders.state === 'ready' && folders.data.length === 0 ? (
                <EmptyState title={t('files.emptyFolders')} />
              ) : null}
              {folders.state === 'ready' && folders.data.length > 0 ? (
                <ul className={styles.list}>
                  {folders.data.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        className={styles.btn}
                        onClick={() => setPath([...path, { id: f.id, name: f.name }])}
                      >
                        <FolderIcon />
                        <span className={styles.name}>{f.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section className={styles.card} aria-labelledby="files-files-h">
              <h2 id="files-files-h" className={styles.title} style={{ fontSize: '1.1rem' }}>
                {t('files.files')}
              </h2>
              {files.state === 'loading' ? <LoadingState /> : null}
              {files.state === 'error' ? (
                <ErrorState message={errorText(t, files.key)} onRetry={reload} />
              ) : null}
              {files.state === 'ready' && files.data.length === 0 ? (
                <EmptyState title={t('files.empty')} />
              ) : null}
              {files.state === 'ready' && files.data.length > 0 ? (
                <ul className={styles.list}>
                  {files.data.map((f) => (
                    <FileRow
                      key={f.id}
                      t={t}
                      api={api}
                      file={f}
                      locale={locale}
                      onChanged={reload}
                      toast={showToast}
                    />
                  ))}
                </ul>
              ) : null}
              {files.state === 'ready' && files.nextCursor !== null ? (
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() => void loadMore(api, { tab, folderId }, files, setFiles)}
                >
                  {t('files.loadMore')}
                </button>
              ) : null}
            </section>
          </>
        )}
      </div>
      {toast !== null ? <SuccessToast message={toast} /> : null}
    </div>
  );
}

async function loadMore(
  api: FilesApi,
  q: { tab: Tab; folderId: string | undefined },
  current: Load<FileRecord[]>,
  set: (l: Load<FileRecord[]>) => void,
): Promise<void> {
  if (current.state !== 'ready' || current.nextCursor === null) return;
  const r = await api.listFiles({ scope: q.tab, folderId: q.folderId, cursor: current.nextCursor });
  if (r.ok) set({ state: 'ready', data: [...current.data, ...r.data], nextCursor: r.nextCursor });
}

function NewFolder(props: {
  t: FilesT;
  api: FilesApi;
  parentId: string | undefined;
  onCreated: () => void;
}) {
  const { t } = props;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" className={styles.btn} onClick={() => setOpen(true)}>
        <FolderIcon />
        {t('files.folder.new')}
      </button>
    );
  return (
    <form
      className={styles.row}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || name.trim() === '') return;
        setBusy(true);
        void props.api.createFolder({ name, parentId: props.parentId ?? null }).then((r) => {
          setBusy(false);
          if (r.ok) {
            setOpen(false);
            setName('');
            setError(null);
            props.onCreated();
          } else setError(errorText(t, r.code === 'NETWORK' ? 'network' : r.message));
        });
      }}
    >
      <label className={styles.label}>
        {t('files.folder.name')}
        <input
          className={styles.input}
          value={name}
          maxLength={255}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
      </label>
      <button
        type="submit"
        className={`${styles.btn} ${styles.btnPrimary}`}
        disabled={busy || name.trim() === ''}
      >
        {t('files.folder.create')}
      </button>
      <button type="button" className={styles.btn} onClick={() => setOpen(false)}>
        {t('files.action.cancel')}
      </button>
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function FileRow(props: {
  t: FilesT;
  api: FilesApi;
  file: FileRecord;
  locale: 'en' | 'my';
  onChanged: () => void;
  toast: (m: string) => void;
}) {
  const { t, file, api } = props;
  const [mode, setMode] = useState<'idle' | 'rename' | 'share' | 'delete'>('idle');
  const [name, setName] = useState(file.displayName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const complete = file.uploadState === 'complete';
  const fail = (r: Extract<ApiResult<unknown>, { ok: false }>): void =>
    setError(errorText(t, r.code === 'NETWORK' ? 'network' : r.message));

  return (
    <li className={styles.item}>
      <div className={styles.row}>
        <span className={`${styles.name} ${styles.grow}`}>
          <FileIcon />
          {file.displayName}
        </span>
        {!complete ? (
          <span className={`${styles.badge} ${styles.badgeWarn}`}>
            {t(
              file.uploadState === 'quarantined'
                ? 'files.status.quarantined'
                : file.uploadState === 'failed'
                  ? 'files.status.failed'
                  : 'files.status.pending',
            )}
          </span>
        ) : null}
      </div>
      <div className={styles.meta}>
        <span>{formatBytes(file.sizeBytes)}</span>
        <span>{t(`files.visibility.${file.visibility}`)}</span>
        <span>{formatInstant(file.createdAt, props.locale)}</span>
      </div>
      <div className={styles.actions}>
        {complete ? (
          <a className={styles.btn} href={file.downloadPath} download>
            <DownloadIcon />
            {t('files.action.download')}
          </a>
        ) : null}
        <button
          type="button"
          className={styles.btn}
          onClick={() => setMode(mode === 'rename' ? 'idle' : 'rename')}
          aria-expanded={mode === 'rename'}
        >
          <EditIcon />
          {t('files.action.rename')}
        </button>
        {complete && file.storageTarget !== 'personal_drive' ? (
          <button
            type="button"
            className={styles.btn}
            onClick={() => setMode(mode === 'share' ? 'idle' : 'share')}
            aria-expanded={mode === 'share'}
          >
            <ShareIcon />
            {t('files.action.share')}
          </button>
        ) : null}
        <button
          type="button"
          className={`${styles.btn} ${styles.btnDanger}`}
          onClick={() => setMode(mode === 'delete' ? 'idle' : 'delete')}
          aria-expanded={mode === 'delete'}
        >
          <TrashIcon />
          {t('files.action.delete')}
        </button>
      </div>

      {mode === 'rename' ? (
        <form
          className={`${styles.panel} ${styles.row}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            void api.renameFile(file.id, name).then((r) => {
              setBusy(false);
              if (r.ok) {
                setMode('idle');
                setError(null);
                props.toast(t('files.toast.renamed'));
                props.onChanged();
              } else fail(r);
            });
          }}
        >
          <label className={styles.label}>
            {t('files.rename.label')}
            <input
              className={styles.input}
              value={name}
              maxLength={255}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          <button
            type="submit"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={busy || name.trim() === ''}
          >
            {t('files.action.save')}
          </button>
          <button type="button" className={styles.btn} onClick={() => setMode('idle')}>
            {t('files.action.cancel')}
          </button>
        </form>
      ) : null}

      {mode === 'delete' ? (
        <div
          className={`${styles.panel} ${styles.row}`}
          role="group"
          aria-label={t('files.action.confirmDelete')}
        >
          <span>{t('files.action.confirmDelete')}</span>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnDanger}`}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api.deleteFile(file.id).then((r) => {
                setBusy(false);
                if (r.ok) {
                  props.toast(t('files.toast.deleted'));
                  props.onChanged();
                } else fail(r);
              });
            }}
          >
            {t('files.action.confirmDeleteYes')}
          </button>
          <button type="button" className={styles.btn} onClick={() => setMode('idle')}>
            {t('files.action.cancel')}
          </button>
        </div>
      ) : null}

      {mode === 'share' ? (
        <SharePanel
          t={t}
          api={api}
          fileId={file.id}
          onClose={() => setMode('idle')}
          toast={props.toast}
        />
      ) : null}
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}

type GrantDraft = { granteeUserId: string; access: 'read' | 'write' };

/**
 * Sharing editor. Loads current grants via the PROPOSED `GET /files/{id}/shares` and saves with the catalogued
 * `PUT` (replace semantics). Grantees are chosen by ID until Member 2 provides a directory/search port.
 */
function SharePanel(props: {
  t: FilesT;
  api: FilesApi;
  fileId: string;
  onClose: () => void;
  toast: (m: string) => void;
}) {
  const { t, api } = props;
  const [grants, setGrants] = useState<GrantDraft[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    void api.getFileShares(props.fileId).then((r) => {
      if (off) return;
      if (r.ok)
        setGrants(r.data.map((g) => ({ granteeUserId: g.granteeUserId, access: g.access })));
      else setLoadError(errorText(t, r.code === 'NETWORK' ? 'network' : r.message));
    });
    return () => {
      off = true;
    };
  }, [api, props.fileId, t]);

  if (loadError !== null)
    return (
      <p className={styles.error} role="alert">
        {loadError}
      </p>
    );
  if (grants === null) return <LoadingState />;
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    userId.trim(),
  );
  return (
    <div className={styles.panel}>
      <h3 style={{ margin: 0, fontSize: '1rem' }}>{t('files.share.title')}</h3>
      {grants.length === 0 ? (
        <p className={styles.meta}>{t('files.share.none')}</p>
      ) : (
        <ul className={styles.list}>
          {grants.map((g) => (
            <li key={g.granteeUserId} className={styles.row}>
              <code className={styles.grow} style={{ overflowWrap: 'anywhere' }}>
                {g.granteeUserId}
              </code>
              <span className={styles.badge}>{t(`files.share.access.${g.access}`)}</span>
              <button
                type="button"
                className={styles.btn}
                onClick={() => setGrants(grants.filter((x) => x.granteeUserId !== g.granteeUserId))}
              >
                {t('files.share.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.row}>
        <label className={`${styles.label} ${styles.grow}`}>
          {t('files.share.userId')}
          <input
            className={styles.input}
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            spellCheck={false}
          />
        </label>
        <label className={styles.label}>
          <span className={styles.srOnly}>{t('files.share.title')}</span>
          <select
            className={styles.select}
            value={access}
            onChange={(e) => setAccess(e.target.value === 'write' ? 'write' : 'read')}
          >
            <option value="read">{t('files.share.access.read')}</option>
            <option value="write">{t('files.share.access.write')}</option>
          </select>
        </label>
        <button
          type="button"
          className={styles.btn}
          disabled={!valid || grants.some((g) => g.granteeUserId === userId.trim())}
          onClick={() => {
            setGrants([...grants, { granteeUserId: userId.trim(), access }]);
            setUserId('');
          }}
        >
          {t('files.share.add')}
        </button>
      </div>
      <small className={styles.meta}>{t('files.share.hint')}</small>
      <div className={styles.actions}>
        <button
          type="button"
          className={`${styles.btn} ${styles.btnPrimary}`}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api.putFileShares(props.fileId, grants).then((r) => {
              setBusy(false);
              if (r.ok) {
                props.toast(t('files.share.saved'));
                props.onClose();
              } else setError(errorText(t, r.code === 'NETWORK' ? 'network' : r.message));
            });
          }}
        >
          {t('files.share.save')}
        </button>
        <button type="button" className={styles.btn} onClick={props.onClose}>
          {t('files.action.cancel')}
        </button>
      </div>
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
