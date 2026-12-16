'use client';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { formatInstant } from '@/shared/i18n';
import { EmptyState } from '@/shared/ui';
import { DraftAttachmentField, type DraftAttachment } from '@/modules/files';
import type { SubmissionVersion } from '@/shared/contracts';
import { useLearningT } from '../i18n/useLearningT';
import type { LearningMessageKey } from '../i18n/messages';
import type { AcceptanceWindow } from '../domain/window';
import type { ActionResult } from './actionResult';
import { Badge, Field, Status, styles, useRunAction } from './common';
import type {
  AssignmentViewModel,
  LessonViewModel,
  StudentGradeViewModel,
  SubjectOption,
} from './viewModels';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function WindowNotice(props: { window: AcceptanceWindow }) {
  const { t } = useLearningT();
  const w = props.window;
  const key: LearningMessageKey =
    w.state === 'not_accepting'
      ? (`learning.window.not_accepting.${w.reason}` as LearningMessageKey)
      : (`learning.window.${w.state}` as LearningMessageKey);
  return <Badge tone={w.state === 'open' ? 'ok' : 'warn'}>{t(key)}</Badge>;
}

export function LessonsView(props: {
  lessons: readonly LessonViewModel['lesson'][];
  subjects: readonly SubjectOption[];
  selectedSubjectId: string | null;
  yearId: string;
  showDrafts: boolean;
}) {
  const { t, locale } = useLearningT();
  const subjectName = (id: string) => props.subjects.find((s) => s.id === id)?.name ?? '';
  return (
    <section className={styles.page} aria-labelledby="lessons-h">
      <div className={styles.header}>
        <h1 id="lessons-h" className={styles.title}>
          {t('learning.lessons.title')}
        </h1>
        <form method="get" className={styles.row}>
          <input type="hidden" name="yearId" value={props.yearId} />
          <label htmlFor="subject-filter" className={styles.muted}>
            {t('learning.lessons.subject')}
          </label>
          <select
            id="subject-filter"
            name="subjectId"
            className={styles.select}
            defaultValue={props.selectedSubjectId ?? ''}
          >
            <option value="">{t('learning.lessons.allSubjects')}</option>
            {props.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button type="submit" className="cl-btn cl-btn--ghost">
            OK
          </button>
        </form>
      </div>
      {props.lessons.length === 0 ? (
        <EmptyState title={t('learning.lessons.empty')} />
      ) : (
        <ul className={styles.list}>
          {props.lessons.map((l) => (
            <li key={l.id} className={styles.card}>
              <div className={styles.row}>
                <a className={styles.link} href={`/lessons/${l.id}`}>
                  <strong>{l.title}</strong>
                </a>
                {l.status === 'draft' && props.showDrafts ? (
                  <Badge tone="warn">{t('learning.lessons.draftBadge')}</Badge>
                ) : null}
              </div>
              <span className={styles.muted}>
                {subjectName(l.subjectId)}
                {l.publishedAt === null
                  ? ''
                  : ` · ${formatInstant(l.publishedAt, locale, { dateStyle: 'medium', timeStyle: 'short' })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LessonDetailView(props: {
  model: LessonViewModel;
  subjectName: string;
  linkedAssignments: readonly { id: string; title: string }[];
  /** Filled by the route with the shared attachment list. */
  attachments?: ReactNode;
}) {
  const { t } = useLearningT();
  const { lesson, resources } = props.model;
  return (
    <article className={styles.page} aria-labelledby="lesson-h">
      <header>
        <p className={styles.muted}>{props.subjectName}</p>
        <h1 id="lesson-h" className={styles.title}>
          {lesson.title}
        </h1>
        {lesson.status === 'draft' ? (
          <Badge tone="warn">{t('learning.lessons.draftBadge')}</Badge>
        ) : null}
      </header>
      {/* Plain text only: user-authored content is never interpreted as HTML. */}
      <div className={`${styles.card} ${styles.body}`}>{lesson.body ?? ''}</div>
      <section className={styles.card} aria-labelledby="res-h">
        <h2 id="res-h">{t('learning.lessons.resources')}</h2>
        {resources.length === 0 ? (
          <p className={styles.muted}>{t('learning.lessons.noResources')}</p>
        ) : (
          <ul className={styles.list}>
            {resources.map((r) => (
              <li key={`${r.position}`}>
                {r.kind === 'url' ? (
                  <>
                    <a
                      className={styles.link}
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                    >
                      {r.title}
                    </a>
                    <div className={styles.muted}>
                      {t('learning.lessons.openExternal', { host: hostOf(r.url) })}
                    </div>
                  </>
                ) : (
                  <span>
                    {r.title}{' '}
                    <span className={styles.muted}>({t('learning.lessons.fileResource')})</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {props.attachments}
      </section>
      {props.linkedAssignments.length === 0 ? null : (
        <section className={styles.card}>
          <h2>{t('learning.lessons.linkedAssignments')}</h2>
          <ul className={styles.list}>
            {props.linkedAssignments.map((a) => (
              <li key={a.id}>
                <a className={styles.link} href={`/assignments/${a.id}`}>
                  {a.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

export function AssignmentsView(props: {
  items: readonly AssignmentViewModel[];
  subjects: readonly SubjectOption[];
  showDrafts: boolean;
}) {
  const { t, locale } = useLearningT();
  const subjectName = (id: string) => props.subjects.find((s) => s.id === id)?.name ?? '';
  return (
    <section className={styles.page} aria-labelledby="asg-h">
      <h1 id="asg-h" className={styles.title}>
        {t('learning.assignments.title')}
      </h1>
      {props.items.length === 0 ? (
        <EmptyState title={t('learning.assignments.empty')} />
      ) : (
        <ul className={styles.list}>
          {props.items.map(({ assignment: a, window: w }) => (
            <li key={a.id} className={styles.card}>
              <div className={styles.row}>
                <a className={styles.link} href={`/assignments/${a.id}`}>
                  <strong>{a.title}</strong>
                </a>
                <WindowNotice window={w} />
                {a.status === 'draft' && props.showDrafts ? (
                  <Badge tone="warn">{t('learning.status.draft')}</Badge>
                ) : null}
              </div>
              <span className={styles.muted}>
                {subjectName(a.subjectId)} ·{' '}
                {a.dueAt === null
                  ? t('learning.assignments.noDue')
                  : `${t('learning.assignments.dueAt')}: ${formatInstant(a.dueAt, locale)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export interface SubmitInput {
  readonly body: string;
  readonly fileIds: readonly string[];
}
export type SubmitAction = (
  idempotencyKey: string,
  input: SubmitInput,
) => Promise<ActionResult<{ versionNo: number; isLate: boolean; replayed: boolean }>>;

export function SubmissionForm(props: {
  window: AcceptanceWindow;
  submit: SubmitAction;
  subjectId?: string;
}) {
  const { t } = useLearningT();
  const { pending, state, run } = useRunAction();
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<readonly DraftAttachment[]>([]);
  // One key per logical attempt: a retry of the SAME content reuses it (safe replay); new content gets a fresh key.
  const attempt = useRef<{ key: string; content: string } | null>(null);
  if (props.window.state === 'not_accepting') {
    return (
      <p role="status" className={styles.muted}>
        {t(`learning.window.not_accepting.${props.window.reason}` as LearningMessageKey)}
      </p>
    );
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fileIds = files.map((f) => f.fileId);
    const content = JSON.stringify([body, fileIds]);
    if (attempt.current === null || attempt.current.content !== content)
      attempt.current = { key: crypto.randomUUID(), content };
    const key = attempt.current.key;
    run(
      () => props.submit(key, { body, fileIds }),
      (v) => {
        attempt.current = null;
        setBody('');
        setFiles([]);
        return t(
          v.replayed
            ? 'learning.submission.replayed'
            : v.isLate
              ? 'learning.submission.successLate'
              : 'learning.submission.success',
          { versionNo: v.versionNo },
        );
      },
    );
  }
  return (
    <form className={styles.form} onSubmit={onSubmit} aria-busy={pending}>
      <Field label={t('learning.submission.body')} hint={t('learning.submission.bodyHint')}>
        {(id, hint) => (
          <textarea
            id={id}
            aria-describedby={hint}
            className={styles.textarea}
            value={body}
            maxLength={50000}
            onChange={(e) => setBody(e.target.value)}
            lang="my"
          />
        )}
      </Field>
      <DraftAttachmentField
        purpose="submission"
        subjectId={props.subjectId}
        fixedSharing
        sharedTarget
        value={files}
        onChange={setFiles}
      />
      <button
        type="submit"
        className="cl-btn"
        disabled={pending || (body.trim() === '' && files.length === 0)}
      >
        {pending ? t('learning.submission.submitting') : t('learning.submission.submit')}
      </button>
      <Status state={state} />
    </form>
  );
}

/** Elements keyed by submission version id, built by the route (server components cannot pass functions). */
export type VersionAttachments = Readonly<Record<string, ReactNode>>;

export function VersionHistory(props: {
  versions: readonly SubmissionVersion[];
  attachments?: VersionAttachments | undefined;
}) {
  const { t, locale } = useLearningT();
  if (props.versions.length === 0)
    return <p className={styles.muted}>{t('learning.submission.none')}</p>;
  return (
    <ol className={styles.list} aria-label={t('learning.submission.versions')}>
      {[...props.versions].reverse().map((v) => (
        <li key={v.id} className={styles.card}>
          <div className={styles.row}>
            <strong>{t('learning.submission.version', { versionNo: v.versionNo })}</strong>
            {v.isLate ? <Badge tone="warn">{t('learning.submission.late')}</Badge> : null}
            <span className={styles.muted}>
              {t('learning.submission.submittedAt', { when: formatInstant(v.submittedAt, locale) })}
            </span>
          </div>
          {v.body === null || v.body === '' ? null : <div className={styles.body}>{v.body}</div>}
          {v.fileIds.length === 0 ? null : (
            <span className={styles.muted}>
              {t('learning.submission.files', { count: v.fileIds.length })}
            </span>
          )}
          {props.attachments?.[v.id]}
        </li>
      ))}
    </ol>
  );
}

export function GradePanel(props: { grades: readonly StudentGradeViewModel[] }) {
  const { t } = useLearningT();
  return (
    <section className={styles.card} aria-labelledby="grade-h">
      <h2 id="grade-h">{t('learning.grade.title')}</h2>
      {props.grades.length === 0 ? (
        <p className={styles.muted}>{t('learning.grade.none')}</p>
      ) : (
        props.grades.map((g) => (
          <div key={g.gradeId} className={styles.card}>
            <div className={styles.row}>
              <span className={styles.stat}>
                {t('learning.grade.score', { score: g.score, max: g.maxScore })}
              </span>
              {g.isEffective ? <Badge tone="ok">{t('learning.grade.effective')}</Badge> : null}
              <span className={styles.muted}>
                {t('learning.grade.forVersion', { versionNo: g.versionNo })}
              </span>
            </div>
            {g.isStale ? (
              <p className={`${styles.alertError} cl-back`} role="status">
                {t('learning.grade.stale')}
              </p>
            ) : null}
            {g.feedback === null || g.feedback === '' ? null : (
              <div>
                <strong>{t('learning.grade.feedback')}</strong>
                <div className={styles.body}>{g.feedback}</div>
              </div>
            )}
          </div>
        ))
      )}
    </section>
  );
}

export function AssignmentDetailView(props: {
  model: AssignmentViewModel;
  subjectName: string;
  lessonLink: { id: string; title: string } | null;
  versions: readonly SubmissionVersion[];
  grades: readonly StudentGradeViewModel[];
  submit: SubmitAction | null;
  attachments?: ReactNode;
  versionAttachments?: VersionAttachments | undefined;
}) {
  const { t, locale } = useLearningT();
  const a = props.model.assignment;
  return (
    <article className={styles.page} aria-labelledby="asg-detail-h">
      <header>
        <p className={styles.muted}>{props.subjectName}</p>
        <h1 id="asg-detail-h" className={styles.title}>
          {a.title}
        </h1>
        <div className={styles.row}>
          <WindowNotice window={props.model.window} />
          <span className={styles.muted}>
            {a.dueAt === null
              ? t('learning.assignments.noDue')
              : `${t('learning.assignments.dueAt')}: ${formatInstant(a.dueAt, locale)}`}{' '}
            · {t('learning.assignments.maxScore')}: {a.maxScore}
          </span>
        </div>
        <p className={styles.muted}>
          {a.latePolicy === 'allow_flagged'
            ? t('learning.assignments.lateAllowed')
            : t('learning.assignments.lateBlocked')}
        </p>
      </header>
      {a.instructions === null || a.instructions === '' ? null : (
        <section className={styles.card}>
          <h2>{t('learning.assignments.instructions')}</h2>
          <div className={styles.body}>{a.instructions}</div>
        </section>
      )}
      {props.attachments === undefined ? null : (
        <section className={styles.card}>{props.attachments}</section>
      )}
      {props.lessonLink === null ? null : (
        <a className={styles.link} href={`/lessons/${props.lessonLink.id}`}>
          {props.lessonLink.title}
        </a>
      )}
      <section className={styles.card} aria-labelledby="sub-h">
        <h2 id="sub-h">{t('learning.submission.title')}</h2>
        {props.submit === null ? null : (
          <SubmissionForm
            window={props.model.window}
            submit={props.submit}
            subjectId={a.subjectId}
          />
        )}
        <VersionHistory versions={props.versions} attachments={props.versionAttachments} />
      </section>
      <GradePanel grades={props.grades} />
    </article>
  );
}
