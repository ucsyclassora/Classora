/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { classoraApi, type ClassoraApi } from '../../api-client';
import type { FeedItem } from '../../contracts';
import type { MessageKey } from '../../i18n';
import { ConfirmDialog } from '../Dialog';
import { PlusIcon, RefreshIcon } from '../icons';
import { useLocale } from '../LocaleProvider';
import { Segment } from '../Segment';
import { EmptyState, ErrorState } from '../states';
import { useViewer } from '../viewer';
import { AnnouncementComposer } from './AnnouncementComposer';
import { FeedCard } from './FeedCard';

interface State {
  status: 'loading' | 'ready' | 'error';
  items: readonly FeedItem[];
  nextCursor: string | null;
  errorKey: MessageKey | null;
  /** Bumped on every reload so cards drop cached detail. */
  generation: number;
}

/** Last first page of the feed: shown at once on the next visit while a fresh copy loads (see AppBoot). */
let feedCache: { items: FeedItem[]; nextCursor: string | null } | null = null;

/** Fills the cache right after sign-in so Home does not open on a loader. */
export async function warmFeed(): Promise<void> {
  const r = await classoraApi.feed();
  if (r.ok) feedCache = { items: r.data, nextCursor: r.nextCursor };
}

export function Feed(props: { api?: ClassoraApi }) {
  const api = props.api ?? classoraApi;
  const { t } = useLocale();
  const canCreate = useViewer()?.permissions.includes('announcements.manage') ?? false;
  const cached = props.api === undefined ? feedCache : null;
  const [state, setState] = useState<State>({
    status: cached === null ? 'loading' : 'ready',
    items: cached?.items ?? [],
    nextCursor: cached?.nextCursor ?? null,
    errorKey: null,
    generation: 0,
  });
  const [busy, setBusy] = useState(false);
  const [composer, setComposer] = useState<{ editId: string | null } | null>(null);
  const [doomed, setDoomed] = useState<FeedItem | null>(null);
  const [deleteError, setDeleteError] = useState<MessageKey | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    setBusy(true);
    const r = await api.feed();
    if (mine !== request.current) return;
    setBusy(false);
    if (r.ok && api === classoraApi) feedCache = { items: r.data, nextCursor: r.nextCursor };
    setState((s) =>
      r.ok
        ? {
            status: 'ready',
            items: r.data,
            nextCursor: r.nextCursor,
            errorKey: null,
            generation: s.generation + 1,
          }
        : { ...s, status: s.items.length === 0 ? 'error' : 'ready', errorKey: r.error.messageKey },
    );
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async (): Promise<void> => {
    if (state.nextCursor === null) return;
    const mine = ++request.current;
    setBusy(true);
    const r = await api.feed(state.nextCursor);
    if (mine !== request.current) return;
    setBusy(false);
    setState((s) => {
      if (!r.ok) return { ...s, errorKey: r.error.messageKey };
      const seen = new Set(s.items.map((i) => `${i.kind}:${i.id}`));
      return {
        ...s,
        items: [...s.items, ...r.data.filter((i) => !seen.has(`${i.kind}:${i.id}`))],
        nextCursor: r.nextCursor,
        errorKey: null,
      };
    });
  };

  const remove = async (): Promise<void> => {
    if (doomed === null) return;
    setBusy(true);
    const r = await api.deleteAnnouncement(doomed.id);
    setBusy(false);
    if (!r.ok) return setDeleteError(r.error.messageKey);
    setDoomed(null);
    void load();
  };

  return (
    <div className="cl-feed">
      <Segment
        level={2}
        titleId="feed-heading"
        title={t('feed.title')}
        tools={
          <>
            {canCreate ? (
              <button
                type="button"
                className="cl-btn cl-btn--sm"
                aria-label={t('announce.new')}
                title={t('announce.new')}
                onClick={() => setComposer({ editId: null })}
              >
                <PlusIcon size={16} />
                <span className="cl-btn__label">{t('announce.new')}</span>
              </button>
            ) : null}
            <button
              type="button"
              className={`cl-iconbtn cl-refresh${busy ? ' cl-refresh--busy' : ''}`}
              aria-label={t('feed.refresh')}
              title={t('feed.refresh')}
              onClick={() => void load()}
              disabled={busy}
            >
              <RefreshIcon />
            </button>
          </>
        }
      />

      {state.status === 'loading' ? (
        <div role="status">
          <span className="cl-sr-only">{t('state.loading')}</span>
          {[0, 1, 2].map((n) => (
            <div key={n} className="cl-skeleton cl-skeleton--card" />
          ))}
        </div>
      ) : null}
      {state.status === 'error' ? (
        <ErrorState message={t(state.errorKey ?? 'state.error')} onRetry={() => void load()} />
      ) : null}
      {state.status === 'ready' && state.errorKey !== null ? (
        <p role="alert" className="cl-error">
          {t(state.errorKey)}
        </p>
      ) : null}
      {state.status === 'ready' && state.items.length === 0 ? (
        <EmptyState title={t('feed.empty')} />
      ) : null}
      {state.items.length === 0 ? null : (
        <ul className="cl-feed__list">
          {state.items.map((item) => (
            <FeedCard
              key={`${state.generation}:${item.kind}:${item.id}`}
              item={item}
              api={api}
              onEdit={(editId) => setComposer({ editId })}
              onDelete={(target) => {
                setDeleteError(null);
                setDoomed(target);
              }}
            />
          ))}
        </ul>
      )}
      {state.status === 'ready' && state.nextCursor !== null ? (
        <button
          type="button"
          className="cl-btn cl-btn--ghost"
          onClick={() => void loadMore()}
          disabled={busy}
        >
          {t('feed.loadMore')}
        </button>
      ) : null}

      {composer === null ? null : (
        <AnnouncementComposer
          api={api}
          editId={composer.editId}
          onClose={() => setComposer(null)}
          onSaved={() => {
            setComposer(null);
            void load();
          }}
        />
      )}
      {doomed === null ? null : (
        <ConfirmDialog
          title={t('announce.deleteTitle')}
          body={t('announce.deleteBody', { title: doomed.title })}
          confirmLabel={t('feed.delete')}
          cancelLabel={t('announce.cancel')}
          closeLabel={t('shell.close')}
          busy={busy}
          error={deleteError === null ? null : t(deleteError)}
          onConfirm={() => void remove()}
          onCancel={() => setDoomed(null)}
        />
      )}
    </div>
  );
}
