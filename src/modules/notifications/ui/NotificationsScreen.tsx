'use client';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
  NOTIFICATION_TYPES,
  Notification as NotificationSchema,
  type Notification,
} from '@/shared/contracts';
import { formatInstant } from '@/shared/i18n';
import { Dialog, EmptyState, ErrorState, LoadingState, Segment, useLocale } from '@/shared/ui';
import { CheckIcon, SettingsIcon } from '@/shared/ui/icons';
import {
  notificationErrorText,
  useNotificationText,
  type NotificationText,
  type NotificationTextKey,
} from '../i18n';
import { Preference as PreferenceSchema, type Preference } from '../schemas';
import { callApi, type ApiResult } from './api';

export interface NotificationsApi {
  list(cursor?: string): Promise<ApiResult<Notification[]>>;
  markRead(request: { ids: string[] } | { all: true }): Promise<ApiResult<{ updated: number }>>;
  preferences(): Promise<ApiResult<Preference[]>>;
  savePreferences(items: Preference[]): Promise<ApiResult<Preference[]>>;
  announce(
    request: { title: string; body: string },
    idempotencyKey: string,
  ): Promise<ApiResult<{ announcementId: string; recipients: number }>>;
}

const Items = <T extends z.ZodTypeAny>(item: T) =>
  z.union([z.array(item), z.object({ items: z.array(item) }).transform((v) => v.items)]);

export const httpNotificationsApi: NotificationsApi = {
  list: (cursor) =>
    callApi(
      `/api/v1/notifications?limit=30${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
      Items(NotificationSchema),
    ),
  markRead: (request) =>
    callApi('/api/v1/notifications/read', z.object({ updated: z.number() }), {
      method: 'POST',
      body: request,
    }),
  preferences: () => callApi('/api/v1/notification-preferences', Items(PreferenceSchema)),
  savePreferences: (items) =>
    callApi('/api/v1/notification-preferences', Items(PreferenceSchema), {
      method: 'PUT',
      body: { items },
    }),
  announce: async (request, key) => {
    // The Idempotency-Key header cannot go through callApi's minimal options, so call directly.
    try {
      const response = await fetch('/api/v1/announcements', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(request),
      });
      const json: unknown = await response.json();
      const parsed = z
        .union([
          z.object({
            ok: z.literal(true),
            data: z.object({ announcementId: z.string(), recipients: z.number() }),
          }),
          z.object({
            ok: z.literal(false),
            error: z.object({ code: z.string(), message: z.string() }),
          }),
        ])
        .safeParse(json);
      if (!parsed.success) throw new Error('bad envelope');
      return parsed.data.ok
        ? { ok: true, data: parsed.data.data, nextCursor: null }
        : { ok: false, error: parsed.data.error };
    } catch {
      return { ok: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'service.unavailable' } };
    }
  },
};

export interface NotificationsViewer {
  userId: string;
  permissions: readonly string[];
}

const POLL_MS = 30_000;

/** Link target per notification. Only ids from the notification itself are used. */
export function notificationHref(n: Notification): string | null {
  // Announcements are read on the Home feed, whatever their entity id.
  if (n.type === 'announcement') return '/';
  if (n.entityId === null) return null;
  switch (n.type) {
    case 'account.requested':
      return '/admin/identity/accounts';
    case 'message.new':
      return `/chat?c=${encodeURIComponent(n.entityId)}`;
    case 'event.created':
    case 'event.reminder':
      return n.entityType === 'event' ? `/calendar?e=${encodeURIComponent(n.entityId)}` : null;
    case 'assignment.published':
    case 'assignment.due_soon':
      return `/assignments/${encodeURIComponent(n.entityId)}`;
    default:
      return null;
  }
}

function describe(n: Notification, t: NotificationText): { title: string; detail: string | null } {
  if (n.type === 'announcement') {
    const title = n.payload['title'];
    const body = n.payload['body'];
    return {
      title: typeof title === 'string' ? title : t('n.type.announcement'),
      detail: typeof body === 'string' ? body : null,
    };
  }
  return { title: t(`n.type.${n.type}` as NotificationTextKey), detail: null };
}

export function NotificationsScreen(props: {
  viewer: NotificationsViewer;
  api?: NotificationsApi;
  onUnreadChange?: (count: number) => void;
}) {
  const { api = httpNotificationsApi } = props;
  const t = useNotificationText();
  const { locale, t: shared } = useLocale();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Preference[] | null>(null);

  const load = useCallback(async () => {
    const result = await api.list();
    if (!result.ok) {
      setError(notificationErrorText(t, result.error.code));
      return;
    }
    setError(null);
    setItems(result.data);
    setCursor(result.nextCursor);
  }, [api, t]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    void api.preferences().then((r) => r.ok && setPrefs(r.data));
  }, [api]);

  const unread = (items ?? []).filter((n) => n.readAt === null).length;
  useEffect(() => {
    props.onUnreadChange?.(unread);
  }, [unread, props]);

  const loadMore = async () => {
    if (cursor === null) return;
    const result = await api.list(cursor);
    if (!result.ok) return setAlert(notificationErrorText(t, result.error.code));
    setItems((list) => {
      const known = new Set((list ?? []).map((n) => n.id));
      return [...(list ?? []), ...result.data.filter((n) => !known.has(n.id))];
    });
    setCursor(result.nextCursor);
  };

  const markRead = async (request: { ids: string[] } | { all: true }) => {
    setAlert(null);
    const result = await api.markRead(request);
    if (!result.ok) return setAlert(notificationErrorText(t, result.error.code));
    const now = new Date().toISOString();
    setItems((list) =>
      (list ?? []).map((n) =>
        n.readAt === null && ('all' in request || request.ids.includes(n.id))
          ? { ...n, readAt: now }
          : n,
      ),
    );
  };

  const togglePref = async (category: Preference['category'], enabled: boolean) => {
    setAlert(null);
    setStatus(null);
    const next = (prefs ?? []).map((p) => (p.category === category ? { ...p, enabled } : p));
    setPrefs(next);
    const result = await api.savePreferences(next.filter((p) => p.category === category));
    if (result.ok) {
      setPrefs(result.data);
      setStatus(t('n.saved'));
    } else {
      setAlert(notificationErrorText(t, result.error.code));
      const fresh = await api.preferences();
      if (fresh.ok) setPrefs(fresh.data);
    }
  };

  return (
    <div className="cl-page">
      <Segment
        tone="page"
        level={1}
        titleId="notifications-title"
        title={
          <>
            {t('n.title')} {unread > 0 ? <span className="m5-badge">{unread}</span> : null}
          </>
        }
        tools={
          <>
            <button
              type="button"
              className="cl-btn cl-btn--ghost cl-btn--sm"
              disabled={unread === 0}
              aria-label={t('n.markAll')}
              title={t('n.markAll')}
              onClick={() => void markRead({ all: true })}
            >
              <CheckIcon size={16} />
              <span className="cl-btn__label">{t('n.markAll')}</span>
            </button>
            <button
              type="button"
              className="cl-iconbtn"
              aria-label={t('n.prefs')}
              title={t('n.prefs')}
              aria-haspopup="dialog"
              onClick={() => setSettingsOpen(true)}
            >
              <SettingsIcon />
            </button>
          </>
        }
      />

      <Segment aria-label={t('n.title')} flush>
        {alert !== null ? (
          <p role="alert" className="m5-alert cl-segment__note">
            {alert}
          </p>
        ) : null}
        {status !== null ? (
          <p role="status" className="m5-muted cl-segment__note">
            {status}
          </p>
        ) : null}

        {error !== null ? <ErrorState message={error} onRetry={() => void load()} /> : null}
        {items === null && error === null ? <LoadingState /> : null}
        {items !== null && items.length === 0 ? <EmptyState title={t('n.empty')} /> : null}
        <ul className="cl-rows">
          {(items ?? []).map((n) => {
            const text = describe(n, t);
            const href = notificationHref(n);
            return (
              <li key={n.id} className={n.readAt === null ? 'cl-row cl-row--unread' : 'cl-row'}>
                <div className="m5-note__main">
                  <strong>{text.title}</strong>
                  {text.detail !== null ? <span data-selectable>{text.detail}</span> : null}
                  <time className="m5-muted" dateTime={n.createdAt}>
                    {formatInstant(n.createdAt, locale, { dateStyle: 'short', timeStyle: 'short' })}
                  </time>
                </div>
                <div className="cl-row__tools">
                  {href !== null ? <a href={href}>{t('n.open')}</a> : null}
                  {n.readAt === null ? (
                    <button
                      type="button"
                      className="m5-link"
                      onClick={() => void markRead({ ids: [n.id] })}
                    >
                      {t('n.markOne')}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {cursor !== null ? (
          <div className="cl-segment__foot">
            <button type="button" className="cl-btn cl-btn--ghost" onClick={() => void loadMore()}>
              {t('n.loadMore')}
            </button>
          </div>
        ) : null}
      </Segment>

      {settingsOpen ? (
        <Dialog
          title={t('n.prefs')}
          closeLabel={shared('shell.close')}
          onClose={() => setSettingsOpen(false)}
          closeOnBackdrop
        >
          <p className="m5-muted">{t('n.prefsHelp')}</p>
          {status !== null ? (
            <p role="status" className="m5-muted">
              {status}
            </p>
          ) : null}
          {alert !== null ? (
            <p role="alert" className="m5-alert">
              {alert}
            </p>
          ) : null}
          {prefs === null ? (
            <LoadingState />
          ) : (
            NOTIFICATION_TYPES.filter(
              // Only people who can approve accounts are offered this category.
              (c) =>
                c !== 'account.requested' || props.viewer.permissions.includes('accounts.approve'),
            ).map((category) => {
              const current = prefs.find((p) => p.category === category);
              return (
                <label key={category} className="m5-check">
                  <input
                    type="checkbox"
                    checked={current?.enabled ?? true}
                    onChange={(e) => void togglePref(category, e.target.checked)}
                  />
                  <span>{t(`n.cat.${category}` as NotificationTextKey)}</span>
                </label>
              );
            })
          )}
        </Dialog>
      ) : null}
    </div>
  );
}
