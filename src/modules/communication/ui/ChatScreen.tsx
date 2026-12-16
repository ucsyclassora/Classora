'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { z } from 'zod';
import {
  Conversation as ConversationSchema,
  Message as MessageSchema,
  MessagePage as MessagePageSchema,
  ProfileSummary as ProfileSchema,
  Subject as SubjectSchema,
  type ConversationId,
  type Message,
  type ProfileSummary,
  type Subject,
} from '@/shared/contracts';
import { DraftAttachmentField, type DraftAttachment } from '@/modules/files';
import { formatInstant } from '@/shared/i18n';
import { EmptyState, ErrorState, LoadingState, useLocale } from '@/shared/ui';
import { errorText, useChatText, type ChatTextKey, type TextFn } from '../i18n';
import {
  isWithinEditWindow,
  mergeLatest,
  mergeOlder,
  replaceMessage,
  type MessageWindow,
} from '../rules';
import type { ConversationSubscriber } from '../realtime';
import { callApi, type ApiResult } from './api';

type Conversation = z.output<typeof ConversationSchema>;

export interface ChatApi {
  listConversations(): Promise<ApiResult<Conversation[]>>;
  listMessages(id: string, before?: string): Promise<ApiResult<z.output<typeof MessagePageSchema>>>;
  send(
    id: string,
    request: { clientMessageId: string; body: string; attachmentFileIds?: readonly string[] },
  ): Promise<ApiResult<Message>>;
  edit(messageId: string, body: string): Promise<ApiResult<Message>>;
  remove(messageId: string): Promise<ApiResult<Message>>;
  moderate(messageId: string): Promise<ApiResult<Message>>;
  markRead(id: string, lastReadMessageId: string): Promise<ApiResult<{ unreadCount: number }>>;
  openPrivate(otherUserId: string): Promise<ApiResult<Conversation>>;
  directory(): Promise<ApiResult<ProfileSummary[]>>;
  subjects(academicYearId: string): Promise<ApiResult<Subject[]>>;
}

const Items = <T extends z.ZodTypeAny>(item: T) =>
  z.union([z.array(item), z.object({ items: z.array(item) }).transform((v) => v.items)]);

/** Real implementation over the catalog endpoints. Tests and previews inject their own. */
export const httpChatApi: ChatApi = {
  listConversations: () => callApi('/api/v1/conversations', Items(ConversationSchema)),
  listMessages: (id, before) =>
    callApi(
      `/api/v1/conversations/${id}/messages?limit=30${before === undefined ? '' : `&before=${encodeURIComponent(before)}`}`,
      MessagePageSchema,
    ),
  send: (id, body) =>
    callApi(`/api/v1/conversations/${id}/messages`, MessageSchema, {
      method: 'POST',
      body: { ...body, attachmentFileIds: body.attachmentFileIds ?? [] },
    }),
  edit: (id, body) =>
    callApi(`/api/v1/messages/${id}`, MessageSchema, { method: 'PATCH', body: { body } }),
  remove: (id) => callApi(`/api/v1/messages/${id}`, MessageSchema, { method: 'DELETE' }),
  moderate: (id) => callApi(`/api/v1/messages/${id}/moderate`, MessageSchema, { method: 'DELETE' }),
  markRead: (id, lastReadMessageId) =>
    callApi(`/api/v1/conversations/${id}/read`, z.object({ unreadCount: z.number() }), {
      method: 'POST',
      body: { lastReadMessageId },
    }),
  openPrivate: (otherUserId) =>
    callApi('/api/v1/conversations/private', ConversationSchema, {
      method: 'POST',
      body: { otherUserId },
    }),
  directory: () => callApi('/api/v1/directory', Items(ProfileSchema)),
  subjects: (year) => callApi(`/api/v1/academic-years/${year}/subjects`, Items(SubjectSchema)),
};

export interface Viewer {
  userId: string;
  permissions: readonly string[];
}

interface Pending {
  key: string;
  body: string;
  fileIds: readonly string[];
  failed: boolean;
  error: string | null;
}

const EMPTY: MessageWindow = { items: [], nextBefore: null };
const POLL_MS = 15_000;

function title(c: Conversation, subjects: Map<string, string>, t: TextFn<ChatTextKey>): string {
  if (c.type === 'class') return t('chat.class');
  if (c.type === 'subject') {
    return (c.subjectId !== null ? subjects.get(c.subjectId) : undefined) ?? t('chat.subject');
  }
  return c.otherParticipant?.displayName ?? t('chat.formerMember');
}

export function ChatScreen(props: {
  viewer: Viewer;
  api?: ChatApi;
  subscribe?: ConversationSubscriber;
  initialConversationId?: string | undefined;
}) {
  const { viewer, api = httpChatApi, subscribe } = props;
  const t = useChatText();
  const { locale } = useLocale();

  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Map<string, string>>(new Map());
  const [activeId, setActiveId] = useState<string | null>(props.initialConversationId ?? null);
  const [win, setWin] = useState<MessageWindow>(EMPTY);
  const [threadState, setThreadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [pending, setPending] = useState<Pending[]>([]);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<readonly DraftAttachment[]>([]);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [live, setLive] = useState(false);
  const [people, setPeople] = useState<ProfileSummary[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [mobileThread, setMobileThread] = useState(props.initialConversationId !== undefined);
  const activeRef = useRef<string | null>(activeId);
  activeRef.current = activeId;

  const fail = useCallback(
    (code: string) => {
      if (code === 'ARCHIVE_READ_ONLY') setReadOnly(true);
      setNotice(errorText(t, code));
    },
    [t],
  );

  const loadConversations = useCallback(async () => {
    setListError(null);
    const result = await api.listConversations();
    if (!result.ok) {
      setListError(errorText(t, result.error.code));
      return;
    }
    setConversations(result.data);
    const years = [
      ...new Set(result.data.filter((c) => c.type === 'subject').map((c) => c.academicYearId)),
    ];
    for (const year of years) {
      const named = await api.subjects(year);
      if (named.ok) setSubjects(new Map(named.data.map((s) => [s.id, s.name])));
    }
  }, [api, t]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const refreshLatest = useCallback(async () => {
    const id = activeRef.current;
    if (id === null) return;
    const latest = await api.listMessages(id);
    if (latest.ok && activeRef.current === id) setWin((w) => mergeLatest(w, latest.data));
  }, [api]);

  useEffect(() => {
    setWin(EMPTY);
    setPending([]);
    setFiles([]); // files chosen for one conversation must never be sent to another
    setEditing(null);
    setNotice(null);
    setReadOnly(false);
    if (activeId === null) {
      setThreadState('idle');
      return;
    }
    let cancelled = false;
    setThreadState('loading');
    void api.listMessages(activeId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setWin(result.data);
        setThreadState('idle');
      } else {
        setThreadState('error');
      }
    });
    const stop = subscribe?.(activeId as ConversationId, {
      onSignal: () => void refreshLatest(),
      onStatus: (status) => setLive(status === 'connected'),
    });
    const timer = setInterval(() => void refreshLatest(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      stop?.();
      setLive(false);
    };
  }, [activeId, api, subscribe, refreshLatest]);

  const newest = win.items[win.items.length - 1];
  useEffect(() => {
    if (activeId === null || newest === undefined || readOnly) return;
    void api.markRead(activeId, newest.id).then((result) => {
      if (!result.ok) return;
      setConversations((list) =>
        list === null
          ? list
          : list.map((c) =>
              c.id === activeId ? { ...c, unreadCount: result.data.unreadCount } : c,
            ),
      );
    });
  }, [activeId, newest?.id, api, readOnly]);

  const submit = useCallback(
    async (item: Pending) => {
      const id = activeRef.current;
      if (id === null) return;
      setPending((p) =>
        p.map((x) => (x.key === item.key ? { ...x, failed: false, error: null } : x)),
      );
      const result = await api.send(id, {
        clientMessageId: item.key,
        body: item.body,
        attachmentFileIds: item.fileIds,
      });
      if (result.ok) {
        setPending((p) => p.filter((x) => x.key !== item.key));
        setWin((w) => replaceMessage(w, result.data));
      } else {
        if (result.error.code === 'ARCHIVE_READ_ONLY') setReadOnly(true);
        setPending((p) =>
          p.map((x) =>
            x.key === item.key ? { ...x, failed: true, error: errorText(t, result.error.code) } : x,
          ),
        );
      }
    },
    [api, t],
  );

  const send = () => {
    const body = draft.trim();
    if (body === '' || activeId === null) return;
    setDraft('');
    const fileIds = files.map((f) => f.fileId);
    setFiles([]);
    const item: Pending = { key: crypto.randomUUID(), body, fileIds, failed: false, error: null };
    setPending((p) => [...p, item]);
    void submit(item);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // isComposing: Burmese and other IMEs use Enter to confirm a candidate; never send then.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const act = async (run: () => Promise<ApiResult<Message>>) => {
    setNotice(null);
    const result = await run();
    if (result.ok) {
      setWin((w) => replaceMessage(w, result.data));
      setEditing(null);
    } else {
      fail(result.error.code);
    }
  };

  const loadOlder = async () => {
    if (activeId === null || win.nextBefore === null) return;
    const older = await api.listMessages(activeId, win.nextBefore);
    if (older.ok) setWin((w) => mergeOlder(w, older.data));
    else fail(older.error.code);
  };

  const openPicker = async () => {
    setPicking(true);
    if (people === null) {
      const result = await api.directory();
      setPeople(result.ok ? result.data.filter((p) => p.id !== viewer.userId) : []);
    }
  };

  const startPrivate = async (otherUserId: string) => {
    const result = await api.openPrivate(otherUserId);
    if (!result.ok) {
      fail(result.error.code);
      return;
    }
    setPicking(false);
    await loadConversations();
    setActiveId(result.data.id);
    setMobileThread(true);
  };

  const active = conversations?.find((c) => c.id === activeId) ?? null;
  const canModerate = viewer.permissions.includes('chat.moderate');
  const canModerateHere = canModerate && active !== null && active.type !== 'private';
  const nowDate = useMemo(() => new Date(), [win]);

  const sidebar = (
    <section className="m5-chat__list" aria-label={t('chat.conversations')}>
      <div className="m5-row">
        <h2 className="m5-h2">{t('chat.conversations')}</h2>
        <button type="button" className="cl-btn cl-btn--ghost" onClick={() => void openPicker()}>
          {t('chat.newPrivate')}
        </button>
      </div>
      {picking ? (
        <div className="m5-card" role="group" aria-label={t('chat.choosePerson')}>
          {people === null ? (
            <LoadingState />
          ) : people.length === 0 ? (
            <EmptyState />
          ) : (
            <ul className="m5-plain">
              {people.map((p) => (
                <li key={p.id}>
                  <button type="button" className="m5-item" onClick={() => void startPrivate(p.id)}>
                    {p.displayName}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="cl-btn cl-btn--ghost" onClick={() => setPicking(false)}>
            {t('chat.cancel')}
          </button>
        </div>
      ) : null}
      {conversations === null && listError === null ? <LoadingState /> : null}
      {listError !== null ? (
        <ErrorState message={listError} onRetry={() => void loadConversations()} />
      ) : null}
      {conversations !== null && conversations.length === 0 ? (
        <EmptyState title={t('chat.empty')} />
      ) : null}
      <ul className="m5-plain">
        {(conversations ?? []).map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="m5-item"
              aria-current={c.id === activeId ? 'true' : undefined}
              onClick={() => {
                setActiveId(c.id);
                setMobileThread(true);
              }}
            >
              <span>{title(c, subjects, t)}</span>
              {c.unreadCount > 0 ? (
                <span className="m5-badge" aria-label={t('chat.unread', { count: c.unreadCount })}>
                  {c.unreadCount}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  const thread = (
    <section
      className="m5-chat__thread"
      aria-label={active === null ? t('chat.title') : title(active, subjects, t)}
    >
      {active === null ? (
        <EmptyState title={t('chat.select')} />
      ) : (
        <>
          <div className="m5-row">
            <button
              type="button"
              className="cl-btn cl-btn--ghost m5-only-mobile cl-back"
              onClick={() => setMobileThread(false)}
            >
              {t('chat.back')}
            </button>
            <h2 className="m5-h2">{title(active, subjects, t)}</h2>
          </div>
          {!live && subscribe !== undefined ? (
            <p className="m5-muted">{t('chat.polling')}</p>
          ) : null}
          {notice !== null ? (
            <p role="alert" className="m5-alert">
              {notice}
            </p>
          ) : null}
          {threadState === 'loading' ? <LoadingState /> : null}
          {threadState === 'error' ? <ErrorState onRetry={() => setActiveId(activeId)} /> : null}
          {win.nextBefore !== null ? (
            <button type="button" className="cl-btn cl-btn--ghost" onClick={() => void loadOlder()}>
              {t('chat.older')}
            </button>
          ) : null}
          {threadState === 'idle' && win.items.length === 0 && pending.length === 0 ? (
            <EmptyState title={t('chat.noMessages')} />
          ) : null}
          <ol className="m5-messages" aria-live="polite">
            {win.items.map((m) => {
              const mine = m.sender.id === viewer.userId;
              const isEditing = editing?.id === m.id;
              return (
                <li key={m.id} className={mine ? 'm5-msg m5-msg--mine' : 'm5-msg'}>
                  <div className="m5-msg__meta">
                    <strong>{m.sender.displayName}</strong>
                    <time dateTime={m.createdAt}>
                      {formatInstant(m.createdAt, locale, { dateStyle: 'short' })}
                    </time>
                    {m.editedAt !== null && !m.deleted ? <span>({t('chat.edited')})</span> : null}
                  </div>
                  {m.deleted ? (
                    <p className="m5-muted">{t('chat.deleted')}</p>
                  ) : isEditing ? (
                    <div className="m5-edit">
                      <textarea
                        value={editing.body}
                        maxLength={4000}
                        aria-label={t('chat.edit')}
                        onChange={(e) => setEditing({ id: m.id, body: e.target.value })}
                      />
                      <button
                        type="button"
                        className="cl-btn"
                        disabled={editing.body.trim() === ''}
                        onClick={() => void act(() => api.edit(m.id, editing.body.trim()))}
                      >
                        {t('chat.save')}
                      </button>
                      <button
                        type="button"
                        className="cl-btn cl-btn--ghost"
                        onClick={() => setEditing(null)}
                      >
                        {t('chat.cancel')}
                      </button>
                    </div>
                  ) : (
                    <p className="m5-msg__body" data-selectable>
                      {m.body}
                    </p>
                  )}
                  {m.attachments.length > 0 && !m.deleted ? (
                    <ul className="m5-plain">
                      {m.attachments.map((a) => (
                        <li key={a.fileId}>
                          <a href={`/api/v1/files/${a.fileId}/download`}>
                            {t('chat.attachment')}: {a.displayName}
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {!m.deleted && !isEditing && !readOnly ? (
                    <div className="m5-actions">
                      {mine && isWithinEditWindow(m.createdAt, nowDate) && m.body !== null ? (
                        <button
                          type="button"
                          className="m5-link"
                          onClick={() => setEditing({ id: m.id, body: m.body ?? '' })}
                        >
                          {t('chat.edit')}
                        </button>
                      ) : null}
                      {mine ? (
                        <button
                          type="button"
                          className="m5-link"
                          onClick={() => void act(() => api.remove(m.id))}
                        >
                          {t('chat.delete')}
                        </button>
                      ) : canModerateHere ? (
                        <button
                          type="button"
                          className="m5-link"
                          onClick={() => void act(() => api.moderate(m.id))}
                        >
                          {t('chat.moderate')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
            {pending.map((p) => (
              <li key={p.key} className="m5-msg m5-msg--mine m5-msg--pending">
                <p className="m5-msg__body" data-selectable>
                  {p.body}
                </p>
                {p.failed ? (
                  <p role="alert" className="m5-alert">
                    {t('chat.failed')}
                    {p.error !== null ? `: ${p.error}` : ''}{' '}
                    <button type="button" className="m5-link" onClick={() => void submit(p)}>
                      {t('chat.retry')}
                    </button>
                  </p>
                ) : (
                  <p className="m5-muted">{t('chat.sending')}</p>
                )}
              </li>
            ))}
          </ol>
          {readOnly ? (
            <p className="m5-muted" role="status">
              {t('chat.readOnly')}
            </p>
          ) : (
            <form
              className="m5-composer"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <textarea
                value={draft}
                maxLength={4000}
                rows={2}
                placeholder={t('chat.placeholder')}
                aria-label={t('chat.placeholder')}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
              />
              <button type="submit" className="cl-btn" disabled={draft.trim() === ''}>
                {t('chat.send')}
              </button>
            </form>
          )}
          {readOnly ? null : (
            // Outside the composer <form>: the picker dialog has its own controls and must not submit it.
            <DraftAttachmentField
              purpose="message_attachment"
              fixedSharing
              sharedTarget
              max={5}
              value={files}
              onChange={setFiles}
            />
          )}
        </>
      )}
    </section>
  );

  return (
    <div className={mobileThread ? 'm5-chat m5-chat--thread' : 'm5-chat'}>
      {sidebar}
      {thread}
    </div>
  );
}
