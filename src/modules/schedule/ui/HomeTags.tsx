'use client';
import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { CalendarEvent as EventSchema, type CalendarEvent } from '@/shared/contracts';
import { formatInstant } from '@/shared/i18n';
import { LoadingState, useLocale } from '@/shared/ui';
import { makeHomeText, type HomeText } from '../home-catalog';
import { buildHomeTags, tagKey, type HomeAnnouncement, type HomeTag } from '../home-feed';
import { toZoned } from '../time';
import { callApi, type ApiResult } from './api';
import styles from './home-tags.module.css';

export interface HomeApi {
  listEvents(from: string, to: string): Promise<ApiResult<CalendarEvent[]>>;
  /** Admin announcements the caller is authorized to read. The server endpoint is NOT implemented yet. */
  listAnnouncements(): Promise<ApiResult<HomeAnnouncement[]>>;
}

const Announcements = z.array(
  z.object({ id: z.string(), title: z.string(), body: z.string(), createdAt: z.string() }),
);

export const httpHomeApi: HomeApi = {
  listEvents: (from, to) =>
    callApi(
      `/api/v1/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      z.array(EventSchema),
    ),
  listAnnouncements: () => callApi('/api/v1/announcements', Announcements),
};

/** One tag. The header is a real button: keyboard operable, announces expanded/collapsed state. */
function Tag(props: {
  tag: HomeTag;
  open: boolean;
  onToggle: () => void;
  t: HomeText;
  locale: 'en' | 'my';
}) {
  const { tag, open, onToggle, t, locale } = props;
  const panelId = `home-tag-${tag.kind}-${tag.id}`;
  const when =
    tag.kind === 'schedule'
      ? tag.allDay
        ? `${toZoned(tag.startsAt).date} · ${t('home.allDay')}`
        : formatInstant(tag.startsAt, locale)
      : t('home.posted', { when: formatInstant(tag.createdAt, locale) });
  return (
    <li className={styles.tag}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
      >
        <span className={styles.title}>{tag.title}</span>
        <span className={styles.meta}>{when}</span>
        {tag.kind === 'schedule' ? (
          <span className={styles.badge}>{t(`home.vis.${tag.visibility}`)}</span>
        ) : null}
        {!open && tag.summary !== null ? <span className={styles.summary}>{tag.summary}</span> : null}
        <span className={styles.meta}>{open ? t('home.collapse') : t('home.expand')}</span>
      </button>
      {open ? (
        <div id={panelId} className={styles.details}>
          {tag.details !== null && tag.details !== '' ? tag.details : t('home.noDetails')}
        </div>
      ) : null}
    </li>
  );
}

/** Presentational and data-driven: every tag comes from `tags` through one loop per group. */
export function HomeTagList(props: {
  tags: readonly HomeTag[];
  scheduleError?: boolean;
  announcementsError?: boolean;
  locale?: 'en' | 'my';
}) {
  const locale = props.locale ?? 'en';
  const t = useMemo(() => makeHomeText(locale), [locale]);
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const groups = [
    { kind: 'schedule' as const, heading: 'home.schedule', empty: 'home.scheduleEmpty', error: 'home.scheduleError', failed: props.scheduleError === true },
    { kind: 'announcement' as const, heading: 'home.announcements', empty: 'home.announcementsEmpty', error: 'home.announcementsError', failed: props.announcementsError === true },
  ] as const;
  return (
    <div className={styles.screen}>
      {groups.map((g) => {
        const items = props.tags.filter((x) => x.kind === g.kind);
        return (
          <section key={g.kind} className={styles.group} aria-labelledby={`home-h-${g.kind}`}>
            <h2 id={`home-h-${g.kind}`} className={styles.heading}>
              {t(g.heading)}
            </h2>
            {g.failed ? (
              <p className={styles.state}>{t(g.error)}</p>
            ) : items.length === 0 ? (
              <p className={styles.state}>{t(g.empty)}</p>
            ) : (
              <ul className={styles.list}>
                {items.map((tag) => (
                  <Tag
                    key={tagKey(tag)}
                    tag={tag}
                    open={openKeys.has(tagKey(tag))}
                    onToggle={() => toggle(tagKey(tag))}
                    t={t}
                    locale={locale}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Loads authorized schedule + announcements and renders the tags. Authorization stays on the server. */
export function HomeTagsScreen(props: { api?: HomeApi; now?: () => Date }) {
  const { api = httpHomeApi, now = () => new Date() } = props;
  const { locale } = useLocale();
  const [state, setState] = useState<
    | { phase: 'loading' }
    | { phase: 'ready'; tags: HomeTag[]; scheduleError: boolean; announcementsError: boolean }
  >({ phase: 'loading' });

  useEffect(() => {
    let cancelled = false;
    const start = now();
    const end = new Date(start.getTime() + 30 * 86_400_000);
    void Promise.all([api.listEvents(start.toISOString(), end.toISOString()), api.listAnnouncements()]).then(
      ([ev, an]) => {
        if (cancelled) return;
        setState({
          phase: 'ready',
          scheduleError: !ev.ok,
          announcementsError: !an.ok,
          tags: buildHomeTags({
            events: ev.ok ? ev.data : [],
            announcements: an.ok ? an.data : [],
            now: start,
          }),
        });
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  if (state.phase === 'loading') return <LoadingState />;
  return (
    <HomeTagList
      tags={state.tags}
      scheduleError={state.scheduleError}
      announcementsError={state.announcementsError}
      locale={locale}
    />
  );
}

