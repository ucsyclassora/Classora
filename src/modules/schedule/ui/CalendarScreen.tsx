'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import {
  AcademicYear as YearSchema,
  CalendarEvent as EventSchema,
  ProfileSummary as ProfileSchema,
  Subject as SubjectSchema,
  type CalendarEvent,
  type ProfileSummary,
  type Subject,
} from '@/shared/contracts';
import { formatInstant } from '@/shared/i18n';
import { EmptyState, ErrorState, LoadingState, useLocale } from '@/shared/ui';
import { calendarErrorText, useCalendarText } from '../i18n';
import { Reminder as ReminderSchema, type Reminder, type RsvpValue } from '../schemas';
import { addDays, addMonths, eventDates, monthGrid, toInstant, toZoned } from '../time';
import { callApi, type ApiResult } from './api';

export interface EventDraft {
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  visibility: 'class' | 'subject' | 'invited';
  subjectId: string | null;
  participantIds?: string[];
}

export interface CalendarApi {
  listEvents(from: string, to: string): Promise<ApiResult<CalendarEvent[]>>;
  setRsvp(id: string, rsvp: RsvpValue): Promise<ApiResult<{ rsvp: RsvpValue }>>;
  listReminders(): Promise<ApiResult<Reminder[]>>;
  createReminder(eventId: string, remindAt: string): Promise<ApiResult<Reminder>>;
  deleteReminder(id: string): Promise<ApiResult<undefined>>;
  createEvent(draft: EventDraft): Promise<ApiResult<CalendarEvent>>;
  updateEvent(id: string, draft: EventDraft): Promise<ApiResult<CalendarEvent>>;
  cancelEvent(id: string): Promise<ApiResult<CalendarEvent>>;
  directory(): Promise<ApiResult<ProfileSummary[]>>;
  activeSubjects(): Promise<ApiResult<Subject[]>>;
}

const Items = <T extends z.ZodTypeAny>(item: T) =>
  z.union([z.array(item), z.object({ items: z.array(item) }).transform((v) => v.items)]);

export const httpCalendarApi: CalendarApi = {
  listEvents: (from, to) =>
    callApi(
      `/api/v1/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      Items(EventSchema),
    ),
  setRsvp: (id, rsvp) =>
    callApi(`/api/v1/events/${id}/rsvp`, z.object({ rsvp: z.enum(['yes', 'no', 'maybe']) }), {
      method: 'PUT',
      body: { rsvp },
    }),
  listReminders: () => callApi('/api/v1/reminders', Items(ReminderSchema)),
  createReminder: (eventId, remindAt) =>
    callApi('/api/v1/reminders', ReminderSchema, { method: 'POST', body: { eventId, remindAt } }),
  deleteReminder: (id) => callApi(`/api/v1/reminders/${id}`, z.undefined(), { method: 'DELETE' }),
  createEvent: (draft) => callApi('/api/v1/events', EventSchema, { method: 'POST', body: draft }),
  updateEvent: (id, draft) =>
    callApi(`/api/v1/events/${id}`, EventSchema, { method: 'PATCH', body: draft }),
  cancelEvent: (id) => callApi(`/api/v1/events/${id}/cancel`, EventSchema, { method: 'POST' }),
  directory: () => callApi('/api/v1/directory', Items(ProfileSchema)),
  activeSubjects: async () => {
    const years = await callApi('/api/v1/academic-years', Items(YearSchema));
    if (!years.ok) return years;
    const active = years.data.find((y) => y.status === 'active');
    if (active === undefined) return { ok: true, data: [], nextCursor: null };
    return callApi(`/api/v1/academic-years/${active.id}/subjects`, Items(SubjectSchema));
  },
};

export interface CalendarViewer {
  userId: string;
  permissions: readonly string[];
}

const OFFSETS = [15, 60, 1440] as const;

export function CalendarScreen(props: {
  viewer: CalendarViewer;
  api?: CalendarApi;
  now?: () => Date;
  initialEventId?: string | undefined;
}) {
  const { viewer, api = httpCalendarApi, now = () => new Date() } = props;
  const t = useCalendarText();
  const { locale } = useLocale();
  const canManage = viewer.permissions.includes('events.manage');

  const today = toZoned(now()).date;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [openId, setOpenId] = useState<string | null>(props.initialEventId ?? null);
  const [form, setForm] = useState<{ event: CalendarEvent | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);

  const grid = useMemo(() => monthGrid(month), [month]);

  const load = useCallback(async () => {
    setError(null);
    const [list, mine] = await Promise.all([
      api.listEvents(grid.from, grid.to),
      api.listReminders(),
    ]);
    if (!list.ok) {
      setError(calendarErrorText(t, list.error.code));
      return;
    }
    setEvents(list.data);
    if (mine.ok) setReminders(mine.data);
  }, [api, grid.from, grid.to, t]);

  useEffect(() => {
    setEvents(null);
    void load();
  }, [load]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events ?? []) {
      for (const d of eventDates(event)) map.set(d, [...(map.get(d) ?? []), event]);
    }
    return map;
  }, [events]);

  const opened = events?.find((e) => e.id === openId) ?? null;
  const dayEvents = byDay.get(selected) ?? [];
  const failure = (code: string) => setAlert(calendarErrorText(t, code));
  const refresh = async () => {
    await load();
  };

  const weekdays = useMemo(
    () =>
      grid.days.slice(0, 7).map((d) =>
        new Intl.DateTimeFormat(locale === 'my' ? 'my-MM' : 'en-GB', {
          weekday: 'short',
          timeZone: 'UTC',
        }).format(new Date(`${d}T00:00:00Z`)),
      ),
    [grid.days, locale],
  );
  const monthLabel = new Intl.DateTimeFormat(locale === 'my' ? 'my-MM' : 'en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));

  const timeText = (e: CalendarEvent) =>
    e.allDay
      ? t('cal.allDay')
      : `${formatInstant(e.startsAt, locale, { dateStyle: 'short', timeStyle: 'short' })} – ${formatInstant(e.endsAt, locale, { dateStyle: 'short', timeStyle: 'short' })}`;

  return (
    <div className="m5-cal">
      <div className="m5-cal__bar">
        <button
          type="button"
          className="cl-btn cl-btn--ghost"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          {t('cal.prev')}
        </button>
        <h2 className="m5-cal__title" aria-live="polite">
          {monthLabel}
        </h2>
        <button
          type="button"
          className="cl-btn cl-btn--ghost"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          {t('cal.next')}
        </button>
        <button
          type="button"
          className="cl-btn cl-btn--ghost"
          onClick={() => {
            setMonth(today.slice(0, 7));
            setSelected(today);
          }}
        >
          {t('cal.today')}
        </button>
        {canManage ? (
          <button type="button" className="cl-btn" onClick={() => setForm({ event: null })}>
            {t('cal.new')}
          </button>
        ) : null}
      </div>

      {error !== null ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {events === null && error === null ? <LoadingState /> : null}
      {alert !== null ? (
        <p role="alert" className="m5-alert">
          {alert}
        </p>
      ) : null}
      {message !== null ? (
        <p role="status" className="m5-muted">
          {message}
        </p>
      ) : null}

      {events !== null ? (
        <div className="m5-grid" role="grid" aria-label={monthLabel}>
          {weekdays.map((w, i) => (
            <div key={i} className="m5-grid__head" role="columnheader">
              {w}
            </div>
          ))}
          {grid.days.map((d) => {
            const list = byDay.get(d) ?? [];
            const classes = [
              'm5-day',
              d.slice(0, 7) !== month ? 'm5-day--other' : '',
              d === today ? 'm5-day--today' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={d}
                type="button"
                role="gridcell"
                className={classes}
                aria-pressed={d === selected}
                aria-label={`${d}${list.length > 0 ? `, ${list.length}` : ''}`}
                onClick={() => setSelected(d)}
              >
                <span>{Number(d.slice(8))}</span>
                {list.slice(0, 2).map((e) => (
                  <span
                    key={e.id}
                    className={e.cancelledAt !== null ? 'm5-dot m5-dot--cancelled' : 'm5-dot'}
                  >
                    {e.title}
                  </span>
                ))}
                {list.length > 2 ? <span className="m5-muted">+{list.length - 2}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {events !== null ? (
        <section className="m5-card" aria-label={t('cal.agenda', { date: selected })}>
          <h3 className="m5-h2">{t('cal.agenda', { date: selected })}</h3>
          {dayEvents.length === 0 ? <EmptyState title={t('cal.noEvents')} /> : null}
          <ul className="m5-plain">
            {dayEvents.map((e) => (
              <li key={e.id}>
                <button type="button" className="m5-item" onClick={() => setOpenId(e.id)}>
                  <span>
                    <strong>{e.title}</strong>
                    <br />
                    <span className="m5-muted">{timeText(e)}</span>
                  </span>
                  {e.cancelledAt !== null ? (
                    <span className="m5-muted">{t('cal.cancelled')}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {opened !== null ? (
        <section className="m5-card" aria-label={opened.title}>
          <div className="m5-row">
            <h3 className="m5-h2">{opened.title}</h3>
            <button type="button" className="cl-btn cl-btn--ghost" onClick={() => setOpenId(null)}>
              {t('cal.close')}
            </button>
          </div>
          <p className="m5-muted">
            {timeText(opened)} · {t(`cal.vis.${opened.visibility}`)}
            {opened.cancelledAt !== null ? ` · ${t('cal.cancelled')}` : ''}
          </p>
          {opened.description !== null ? (
            <p data-selectable className="m5-desc">
              {opened.description}
            </p>
          ) : null}

          {opened.cancelledAt === null ? (
            <>
              <div role="group" aria-label={t('cal.rsvp')} className="m5-seg">
                {(['yes', 'no', 'maybe'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className="cl-btn cl-btn--ghost"
                    onClick={() =>
                      void (async () => {
                        setAlert(null);
                        const result = await api.setRsvp(opened.id, v);
                        if (!result.ok) failure(result.error.code);
                      })()
                    }
                  >
                    {t(`cal.rsvp.${v}`)}
                  </button>
                ))}
              </div>

              <div className="m5-field">
                <span>{t('cal.remind')}</span>
                <div className="m5-seg">
                  {OFFSETS.map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      className="cl-btn cl-btn--ghost"
                      onClick={() =>
                        void (async () => {
                          setAlert(null);
                          const at = new Date(Date.parse(opened.startsAt) - minutes * 60_000);
                          if (at.getTime() <= now().getTime()) {
                            setAlert(t('cal.reminderPast'));
                            return;
                          }
                          const result = await api.createReminder(opened.id, at.toISOString());
                          if (result.ok) {
                            setMessage(
                              t('cal.reminderSet', {
                                when: formatInstant(at, locale, {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                }),
                              }),
                            );
                            await refresh();
                          } else failure(result.error.code);
                        })()
                      }
                    >
                      {t(`cal.remind.${minutes}`)}
                    </button>
                  ))}
                </div>
                <ul className="m5-plain">
                  {reminders
                    .filter((r) => r.eventId === opened.id && r.state === 'scheduled')
                    .map((r) => (
                      <li key={r.id} className="m5-row">
                        <span>
                          {t('cal.reminderSet', {
                            when: formatInstant(r.remindAt, locale, {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            }),
                          })}
                        </span>
                        <button
                          type="button"
                          className="m5-link"
                          onClick={() =>
                            void (async () => {
                              const result = await api.deleteReminder(r.id);
                              if (result.ok) await refresh();
                              else failure(result.error.code);
                            })()
                          }
                        >
                          {t('cal.reminderRemove')}
                        </button>
                      </li>
                    ))}
                </ul>
              </div>

              {canManage ? (
                <div className="m5-row">
                  <button
                    type="button"
                    className="cl-btn cl-btn--ghost"
                    onClick={() => setForm({ event: opened })}
                  >
                    {t('cal.edit')}
                  </button>
                  <button
                    type="button"
                    className="cl-btn cl-btn--ghost"
                    onClick={() =>
                      void (async () => {
                        if (!window.confirm(t('cal.confirmCancel'))) return;
                        const result = await api.cancelEvent(opened.id);
                        if (result.ok) await refresh();
                        else failure(result.error.code);
                      })()
                    }
                  >
                    {t('cal.cancelEvent')}
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}

      {form !== null ? (
        <EventForm
          api={api}
          event={form.event}
          defaultDate={selected}
          onClose={() => setForm(null)}
          onSaved={async (saved) => {
            setForm(null);
            setMessage(t('cal.saved'));
            setOpenId(saved.id);
            setSelected(toZoned(saved.startsAt).date);
            await refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function EventForm(props: {
  api: CalendarApi;
  event: CalendarEvent | null;
  defaultDate: string;
  onClose(): void;
  onSaved(event: CalendarEvent): Promise<void>;
}) {
  const { api, event } = props;
  const t = useCalendarText();
  const start = event === null ? null : toZoned(event.startsAt);
  const end = event === null ? null : toZoned(event.endsAt);
  const lastDay =
    event !== null && event.allDay ? addDays(end?.date ?? props.defaultDate, -1) : null;

  const [title, setTitle] = useState(event?.title ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [date, setDate] = useState(start?.date ?? props.defaultDate);
  const [endDate, setEndDate] = useState(lastDay ?? start?.date ?? props.defaultDate);
  const [startTime, setStartTime] = useState(
    event !== null && !event.allDay ? (start?.time ?? '09:00') : '09:00',
  );
  const [endTime, setEndTime] = useState(
    event !== null && !event.allDay ? (end?.time ?? '10:00') : '10:00',
  );
  const [visibility, setVisibility] = useState<'class' | 'subject' | 'invited'>(
    event?.visibility ?? 'class',
  );
  const [subjectId, setSubjectId] = useState(event?.subjectId ?? '');
  const [invited, setInvited] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [people, setPeople] = useState<ProfileSummary[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.activeSubjects().then((r) => r.ok && setSubjects(r.data));
  }, [api]);
  useEffect(() => {
    if (visibility === 'invited' && people.length === 0) {
      void api.directory().then((r) => r.ok && setPeople(r.data));
    }
  }, [api, visibility, people.length]);

  const submit = async () => {
    setProblem(null);
    if (title.trim() === '') return setProblem(t('cal.err.title'));
    const startsAt = allDay ? toInstant(date, '00:00') : toInstant(date, startTime);
    const endsAt = allDay ? toInstant(addDays(endDate, 1), '00:00') : toInstant(date, endTime);
    if (startsAt === null || endsAt === null) return setProblem(t('cal.err.time'));
    if (Date.parse(endsAt) <= Date.parse(startsAt)) return setProblem(t('cal.err.times'));
    if (visibility === 'subject' && subjectId === '') return setProblem(t('cal.err.subject'));
    if (visibility === 'invited' && invited.length === 0 && event?.visibility !== 'invited') {
      return setProblem(t('cal.err.people'));
    }
    const draft: EventDraft = {
      title: title.trim(),
      description: description.trim() === '' ? null : description.trim(),
      startsAt,
      endsAt,
      allDay,
      visibility,
      subjectId: visibility === 'subject' ? subjectId : null,
      ...(visibility === 'invited' && (invited.length > 0 || event === null)
        ? { participantIds: invited }
        : {}),
    };
    setBusy(true);
    const result =
      event === null ? await api.createEvent(draft) : await api.updateEvent(event.id, draft);
    setBusy(false);
    if (result.ok) await props.onSaved(result.data);
    else setProblem(calendarErrorText(t, result.error.code));
  };

  return (
    <form
      className="m5-card m5-form"
      aria-label={event === null ? t('cal.new') : t('cal.edit')}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="m5-field">
        <span>{t('cal.f.title')}</span>
        <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="m5-field">
        <span>{t('cal.f.description')}</span>
        <textarea
          value={description}
          maxLength={4000}
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className="m5-check">
        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        <span>{t('cal.f.allDay')}</span>
      </label>
      <label className="m5-field">
        <span>{t('cal.f.date')}</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      {allDay ? (
        <label className="m5-field">
          <span>{t('cal.f.endDate')}</span>
          <input
            type="date"
            value={endDate}
            min={date}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
      ) : (
        <div className="m5-row">
          <label className="m5-field">
            <span>{t('cal.f.start')}</span>
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </label>
          <label className="m5-field">
            <span>{t('cal.f.end')}</span>
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </label>
        </div>
      )}
      <p className="m5-muted">{t('cal.timesNote')}</p>
      <label className="m5-field">
        <span>{t('cal.f.visibility')}</span>
        <select
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as typeof visibility)}
        >
          <option value="class">{t('cal.vis.class')}</option>
          <option value="subject">{t('cal.vis.subject')}</option>
          <option value="invited">{t('cal.vis.invited')}</option>
        </select>
      </label>
      {visibility === 'subject' ? (
        <label className="m5-field">
          <span>{t('cal.f.subject')}</span>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">{t('cal.f.pickSubject')}</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {visibility === 'invited' ? (
        <fieldset className="m5-field">
          <legend>{t('cal.f.people')}</legend>
          {people.map((p) => (
            <label key={p.id} className="m5-check">
              <input
                type="checkbox"
                checked={invited.includes(p.id)}
                onChange={(e) =>
                  setInvited((list) =>
                    e.target.checked ? [...list, p.id] : list.filter((id) => id !== p.id),
                  )
                }
              />
              <span>{p.displayName}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {problem !== null ? (
        <p role="alert" className="m5-alert">
          {problem}
        </p>
      ) : null}
      <div className="m5-row">
        <button type="submit" className="cl-btn" disabled={busy}>
          {t('cal.save')}
        </button>
        <button type="button" className="cl-btn cl-btn--ghost" onClick={() => props.onClose()}>
          {t('cal.close')}
        </button>
      </div>
    </form>
  );
}
