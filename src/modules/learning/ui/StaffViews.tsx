'use client';
import { useState, type FormEvent, type ReactNode } from 'react';
import { formatInstant } from '@/shared/i18n';
import { EmptyState } from '@/shared/ui';
import type { Assignment, SubmissionVersion } from '@/shared/contracts';
import { classroomLocalToInstant, instantToClassroomLocal } from '../domain/time';
import { useLearningT } from '../i18n/useLearningT';
import type { ActionResult } from './actionResult';
import { Badge, Field, Status, styles, useRunAction } from './common';
import { WindowNotice, type VersionAttachments } from './StudentViews';
import type { AssignmentViewModel, LessonViewModel, SubjectOption } from './viewModels';

type Act<A extends unknown[] = []> = (...args: A) => Promise<ActionResult<unknown>>;

export interface LessonFormValues {
  readonly title: string;
  readonly body: string;
  readonly subjectId: string;
}

/** Create (no `model`) or edit a lesson. Subject is fixed after creation. */
export function LessonEditor(props: {
  model: LessonViewModel | null;
  subjects: readonly SubjectOption[];
  readOnly: boolean;
  save: Act<[LessonFormValues]>;
  publish?: Act;
  unpublish?: Act;
  remove?: Act;
  addLink?: Act<[{ url: string; title: string }]>;
  removeResource?: Act<[number]>;
  attachments?: ReactNode;
}) {
  const { t } = useLearningT();
  const form = useRunAction();
  const lifecycle = useRunAction();
  const link = useRunAction();
  const [title, setTitle] = useState(props.model?.lesson.title ?? '');
  const [body, setBody] = useState(props.model?.lesson.body ?? '');
  const [subjectId, setSubjectId] = useState(
    props.model?.lesson.subjectId ?? props.subjects[0]?.id ?? '',
  );
  const [url, setUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const editing = props.model !== null;
  const disabled = props.readOnly || form.pending;

  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    form.run(
      () => props.save({ title, body, subjectId }),
      () => t('learning.manage.saved'),
    );
  }
  function onAddLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (props.addLink === undefined) return;
    const add = props.addLink;
    link.run(
      () => add({ url, title: linkTitle }),
      () => {
        setUrl('');
        setLinkTitle('');
        return t('learning.manage.saved');
      },
    );
  }
  return (
    <section className={styles.page} aria-labelledby="lesson-edit-h">
      <h1 id="lesson-edit-h" className={styles.title}>
        {editing ? props.model?.lesson.title : t('learning.manage.newLesson')}
      </h1>
      {props.readOnly ? (
        <p role="status" className={styles.alertError}>
          {t('learning.manage.readOnlyYear')}
        </p>
      ) : null}
      <form className={styles.form} onSubmit={onSave} aria-busy={form.pending}>
        {editing ? null : (
          <Field label={t('learning.manage.fieldSubject')}>
            {(id) => (
              <select
                id={id}
                className={styles.select}
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                {props.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t('learning.manage.fieldTitle')}>
          {(id) => (
            <input
              id={id}
              className={styles.input}
              value={title}
              maxLength={200}
              required
              onChange={(e) => setTitle(e.target.value)}
              disabled={props.readOnly}
            />
          )}
        </Field>
        <Field label={t('learning.manage.fieldBody')}>
          {(id) => (
            <textarea
              id={id}
              className={styles.textarea}
              value={body}
              maxLength={50000}
              onChange={(e) => setBody(e.target.value)}
              disabled={props.readOnly}
              lang="my"
            />
          )}
        </Field>
        <button
          type="submit"
          className="cl-btn"
          disabled={disabled || title.trim() === '' || subjectId === ''}
        >
          {form.pending ? t('learning.manage.saving') : t('learning.manage.save')}
        </button>
        <Status state={form.state} />
      </form>
      {props.attachments === undefined ? null : (
        <div className={styles.card}>{props.attachments}</div>
      )}

      {props.model === null ? null : (
        <>
          <div className={styles.row}>
            <Badge tone={props.model.lesson.status === 'published' ? 'ok' : 'warn'}>
              {t(`learning.status.${props.model.lesson.status}`)}
            </Badge>
            {props.model.lesson.status === 'draft' && props.publish !== undefined ? (
              <button
                type="button"
                className="cl-btn"
                disabled={props.readOnly || lifecycle.pending}
                onClick={() =>
                  lifecycle.run(props.publish as Act, () => t('learning.manage.saved'))
                }
              >
                {t('learning.manage.publish')}
              </button>
            ) : null}
            {props.model.lesson.status === 'published' && props.unpublish !== undefined ? (
              <button
                type="button"
                className="cl-btn cl-btn--ghost"
                disabled={props.readOnly || lifecycle.pending}
                onClick={() =>
                  lifecycle.run(props.unpublish as Act, () => t('learning.manage.saved'))
                }
              >
                {t('learning.manage.unpublish')}
              </button>
            ) : null}
            {props.remove === undefined ? null : (
              <button
                type="button"
                className="cl-btn cl-btn--ghost"
                disabled={props.readOnly || lifecycle.pending}
                onClick={() => lifecycle.run(props.remove as Act, () => t('learning.manage.saved'))}
              >
                {t('learning.manage.delete')}
              </button>
            )}
          </div>
          <Status state={lifecycle.state} />
          <section className={styles.card} aria-labelledby="res-edit-h">
            <h2 id="res-edit-h">{t('learning.lessons.resources')}</h2>
            <ul className={styles.list}>
              {props.model.resources.map((r) => (
                <li key={r.position} className={styles.row}>
                  <span>{r.title}</span>
                  <span className={styles.muted}>
                    {r.kind === 'url' ? r.url : t('learning.lessons.fileResource')}
                  </span>
                  {props.removeResource === undefined ? null : (
                    <button
                      type="button"
                      className="cl-btn cl-btn--ghost"
                      disabled={props.readOnly || link.pending}
                      onClick={() =>
                        link.run(
                          () => (props.removeResource as Act<[number]>)(r.position),
                          () => t('learning.manage.saved'),
                        )
                      }
                    >
                      {t('learning.manage.removeResource')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {props.addLink === undefined ? null : (
              <form className={styles.form} onSubmit={onAddLink}>
                <h3>{t('learning.manage.addUrl')}</h3>
                <Field label={t('learning.manage.fieldResourceTitle')}>
                  {(id) => (
                    <input
                      id={id}
                      className={styles.input}
                      value={linkTitle}
                      maxLength={200}
                      onChange={(e) => setLinkTitle(e.target.value)}
                    />
                  )}
                </Field>
                <Field label={t('learning.manage.fieldUrl')}>
                  {(id) => (
                    <input
                      id={id}
                      className={styles.input}
                      type="url"
                      inputMode="url"
                      value={url}
                      maxLength={2048}
                      placeholder="https://"
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  )}
                </Field>
                <button
                  type="submit"
                  className="cl-btn"
                  disabled={props.readOnly || link.pending || url === '' || linkTitle.trim() === ''}
                >
                  {t('learning.manage.addLink')}
                </button>
                <Status state={link.state} />
              </form>
            )}
          </section>
        </>
      )}
    </section>
  );
}

export function ManageLessonList(props: {
  lessons: readonly LessonViewModel['lesson'][];
  subjects: readonly SubjectOption[];
  basePath: string;
}) {
  const { t } = useLearningT();
  if (props.lessons.length === 0) return <EmptyState title={t('learning.lessons.empty')} />;
  return (
    <ul className={styles.list}>
      {props.lessons.map((l) => (
        <li key={l.id} className={styles.card}>
          <div className={styles.row}>
            <a className={styles.link} href={`${props.basePath}/${l.id}`}>
              <strong>{l.title}</strong>
            </a>
            <Badge tone={l.status === 'published' ? 'ok' : 'warn'}>
              {t(`learning.status.${l.status}`)}
            </Badge>
          </div>
          <span className={styles.muted}>
            {props.subjects.find((s) => s.id === l.subjectId)?.name ?? ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface AssignmentFormValues {
  readonly title: string;
  readonly instructions: string;
  readonly subjectId: string;
  readonly dueAtLocal: string;
  readonly maxScore: string;
  readonly latePolicy: Assignment['latePolicy'];
}

export function AssignmentEditor(props: {
  model: AssignmentViewModel | null;
  subjects: readonly SubjectOption[];
  readOnly: boolean;
  save: Act<[AssignmentFormValues]>;
  publish?: Act;
  close?: Act;
  reopen?: Act<[string]>;
  attachments?: ReactNode;
}) {
  const { t, locale } = useLearningT();
  const form = useRunAction();
  const lifecycle = useRunAction();
  const a = props.model?.assignment ?? null;
  const [values, setValues] = useState<AssignmentFormValues>({
    title: a?.title ?? '',
    instructions: a?.instructions ?? '',
    subjectId: a?.subjectId ?? props.subjects[0]?.id ?? '',
    dueAtLocal: a?.dueAt == null ? '' : instantToClassroomLocal(a.dueAt),
    maxScore: a === null ? '10' : String(a.maxScore),
    latePolicy: a?.latePolicy ?? 'allow_flagged',
  });
  const [reopenDue, setReopenDue] = useState('');
  const set = <K extends keyof AssignmentFormValues>(k: K, v: AssignmentFormValues[K]) =>
    setValues((p) => ({ ...p, [k]: v }));
  const maxOk = /^\d{1,5}(\.\d{1,2})?$/.test(values.maxScore) && Number(values.maxScore) > 0;
  const dueOk = values.dueAtLocal === '' || classroomLocalToInstant(values.dueAtLocal) !== null;

  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    form.run(
      () => props.save(values),
      () => t('learning.manage.saved'),
    );
  }
  const status = a?.status;
  return (
    <section className={styles.page} aria-labelledby="asg-edit-h">
      <h1 id="asg-edit-h" className={styles.title}>
        {a === null ? t('learning.manage.newAssignment') : a.title}
      </h1>
      {props.readOnly ? (
        <p role="status" className={styles.alertError}>
          {t('learning.manage.readOnlyYear')}
        </p>
      ) : null}
      {props.model === null ? null : (
        <div className={styles.row}>
          <Badge tone={status === 'published' ? 'ok' : 'warn'}>
            {t(`learning.status.${status ?? 'draft'}`)}
          </Badge>
          <WindowNotice window={props.model.window} />
          {a?.dueAt == null ? null : (
            <span className={styles.muted}>
              {t('learning.assignments.dueAt')}: {formatInstant(a.dueAt, locale)}
            </span>
          )}
        </div>
      )}
      <form className={styles.form} onSubmit={onSave} aria-busy={form.pending}>
        {a !== null ? null : (
          <Field label={t('learning.manage.fieldSubject')}>
            {(id) => (
              <select
                id={id}
                className={styles.select}
                value={values.subjectId}
                onChange={(e) => set('subjectId', e.target.value)}
              >
                {props.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t('learning.manage.fieldTitle')}>
          {(id) => (
            <input
              id={id}
              className={styles.input}
              value={values.title}
              maxLength={200}
              required
              disabled={props.readOnly}
              onChange={(e) => set('title', e.target.value)}
            />
          )}
        </Field>
        <Field label={t('learning.manage.fieldInstructions')}>
          {(id) => (
            <textarea
              id={id}
              className={styles.textarea}
              value={values.instructions}
              maxLength={50000}
              disabled={props.readOnly}
              onChange={(e) => set('instructions', e.target.value)}
              lang="my"
            />
          )}
        </Field>
        <Field label={t('learning.manage.fieldDueAt')}>
          {(id) => (
            <input
              id={id}
              className={styles.input}
              type="datetime-local"
              value={values.dueAtLocal}
              disabled={props.readOnly || status === 'closed'}
              onChange={(e) => set('dueAtLocal', e.target.value)}
            />
          )}
        </Field>
        <Field label={t('learning.manage.fieldMaxScore')}>
          {(id) => (
            <input
              id={id}
              className={styles.input}
              inputMode="decimal"
              value={values.maxScore}
              disabled={props.readOnly}
              onChange={(e) => set('maxScore', e.target.value)}
            />
          )}
        </Field>
        <Field label={t('learning.manage.fieldLatePolicy')}>
          {(id) => (
            <select
              id={id}
              className={styles.select}
              value={values.latePolicy}
              disabled={props.readOnly || status === 'closed'}
              onChange={(e) =>
                set('latePolicy', e.target.value === 'block' ? 'block' : 'allow_flagged')
              }
            >
              <option value="allow_flagged">{t('learning.manage.latePolicy.allow_flagged')}</option>
              <option value="block">{t('learning.manage.latePolicy.block')}</option>
            </select>
          )}
        </Field>
        <button
          type="submit"
          className="cl-btn"
          disabled={
            props.readOnly || form.pending || values.title.trim() === '' || !maxOk || !dueOk
          }
        >
          {form.pending ? t('learning.manage.saving') : t('learning.manage.save')}
        </button>
        <Status state={form.state} />
      </form>
      {props.attachments === undefined ? null : (
        <div className={styles.card}>{props.attachments}</div>
      )}
      {props.model === null ? null : (
        <div className={styles.card}>
          <div className={styles.row}>
            {status === 'draft' && props.publish !== undefined ? (
              <button
                type="button"
                className="cl-btn"
                disabled={props.readOnly || lifecycle.pending}
                onClick={() =>
                  lifecycle.run(props.publish as Act, () => t('learning.manage.saved'))
                }
              >
                {t('learning.manage.publish')}
              </button>
            ) : null}
            {status === 'published' && props.close !== undefined ? (
              <button
                type="button"
                className="cl-btn cl-btn--ghost"
                disabled={props.readOnly || lifecycle.pending}
                onClick={() => lifecycle.run(props.close as Act, () => t('learning.manage.saved'))}
              >
                {t('learning.manage.close')}
              </button>
            ) : null}
          </div>
          {status === 'closed' && props.reopen !== undefined ? (
            <div className={styles.form}>
              <Field label={t('learning.manage.reopenDue')}>
                {(id) => (
                  <input
                    id={id}
                    className={styles.input}
                    type="datetime-local"
                    value={reopenDue}
                    onChange={(e) => setReopenDue(e.target.value)}
                  />
                )}
              </Field>
              <button
                type="button"
                className="cl-btn"
                disabled={props.readOnly || lifecycle.pending}
                onClick={() =>
                  lifecycle.run(
                    () => (props.reopen as Act<[string]>)(reopenDue),
                    () => t('learning.manage.saved'),
                  )
                }
              >
                {t('learning.manage.reopen')}
              </button>
            </div>
          ) : null}
          <a
            className={styles.link}
            href={`/admin/learning/assignments/${a?.id ?? ''}/submissions`}
          >
            {t('learning.manage.viewSubmissions')}
          </a>
          <Status state={lifecycle.state} />
        </div>
      )}
    </section>
  );
}

export function ManageAssignmentList(props: {
  items: readonly AssignmentViewModel[];
  subjects: readonly SubjectOption[];
  basePath: string;
}) {
  const { t } = useLearningT();
  if (props.items.length === 0) return <EmptyState title={t('learning.assignments.empty')} />;
  return (
    <ul className={styles.list}>
      {props.items.map(({ assignment: a, window: w }) => (
        <li key={a.id} className={styles.card}>
          <div className={styles.row}>
            <a className={styles.link} href={`${props.basePath}/${a.id}`}>
              <strong>{a.title}</strong>
            </a>
            <Badge tone={a.status === 'published' ? 'ok' : 'warn'}>
              {t(`learning.status.${a.status}`)}
            </Badge>
            <WindowNotice window={w} />
          </div>
          <span className={styles.muted}>
            {props.subjects.find((s) => s.id === a.subjectId)?.name ?? ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface ReviewRow {
  readonly studentId: string;
  readonly studentLabel: string;
  readonly latestVersionNo: number;
  readonly submittedAt: string | null;
  readonly isLate: boolean;
}

export function SubmissionsTable(props: {
  rows: readonly ReviewRow[];
  basePath: string;
  nextHref: string | null;
}) {
  const { t, locale } = useLearningT();
  if (props.rows.length === 0) return <EmptyState title={t('learning.review.noSubmissions')} />;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t('learning.review.student')}</th>
            <th scope="col">{t('learning.review.latestVersion')}</th>
            <th scope="col" />
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r) => (
            <tr key={r.studentId}>
              <td>{r.studentLabel}</td>
              <td>
                {t('learning.submission.version', { versionNo: r.latestVersionNo })}{' '}
                {r.isLate ? <Badge tone="warn">{t('learning.submission.late')}</Badge> : null}
                {r.submittedAt === null ? null : (
                  <div className={styles.muted}>{formatInstant(r.submittedAt, locale)}</div>
                )}
              </td>
              <td>
                <a className={styles.link} href={`${props.basePath}?student=${r.studentId}`}>
                  {t('learning.review.openVersion')}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {props.nextHref === null ? null : (
        <a className={styles.link} href={props.nextHref}>
          {t('learning.review.nextPage')}
        </a>
      )}
    </div>
  );
}

export interface GradeFormValues {
  readonly score: string;
  readonly feedback: string;
  readonly reason: string;
}

export interface ReviewRevision {
  readonly revisionNo: number;
  readonly score: number;
  readonly maxScore: number;
  readonly reason: string | null;
  readonly gradedAt: string;
}

/** One student's submission (all versions) with grading. The grader sees every version; grading targets one version. */
export function SubmissionReview(props: {
  studentLabel: string;
  versions: readonly SubmissionVersion[];
  maxScore: number;
  isOwnWork: boolean;
  grade: {
    gradeId: string;
    released: boolean;
    revisionNo: number;
    score: number;
    feedback: string | null;
    versionNo: number;
  } | null;
  revisions: readonly ReviewRevision[];
  gradeVersion: Act<[string, GradeFormValues]>;
  release: Act<[string]> | null;
  attachments?: VersionAttachments | undefined;
}) {
  const { t, locale } = useLearningT();
  const save = useRunAction();
  const rel = useRunAction();
  const latest = props.versions[props.versions.length - 1];
  const [score, setScore] = useState(props.grade === null ? '' : String(props.grade.score));
  const [feedback, setFeedback] = useState(props.grade?.feedback ?? '');
  const [reason, setReason] = useState('');
  const revising = props.grade !== null;
  const scoreOk =
    /^\d{1,5}(\.\d{1,2})?$/.test(score) && Number(score) >= 0 && Number(score) <= props.maxScore;

  if (latest === undefined) return <EmptyState title={t('learning.review.noSubmissions')} />;
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (latest === undefined) return;
    save.run(
      () => props.gradeVersion(latest.id, { score, feedback, reason }),
      () => t('learning.manage.saved'),
    );
  }
  return (
    <section className={styles.page} aria-labelledby="review-h">
      <h1 id="review-h" className={styles.title}>
        {props.studentLabel}
      </h1>
      <ol className={styles.list}>
        {[...props.versions].reverse().map((v) => (
          <li key={v.id} className={styles.card}>
            <div className={styles.row}>
              <strong>{t('learning.submission.version', { versionNo: v.versionNo })}</strong>
              {v.isLate ? <Badge tone="warn">{t('learning.submission.late')}</Badge> : null}
              <span className={styles.muted}>{formatInstant(v.submittedAt, locale)}</span>
            </div>
            <div className={styles.body}>{v.body ?? ''}</div>
            {props.attachments?.[v.id]}
          </li>
        ))}
      </ol>
      {props.isOwnWork ? (
        <p role="alert" className={styles.alertError}>
          {t('learning.review.cannotGradeOwn')}
        </p>
      ) : (
        <form className={styles.form} onSubmit={onSubmit} aria-busy={save.pending}>
          <p className={styles.muted}>
            {t('learning.grade.forVersion', { versionNo: latest.versionNo })}
          </p>
          <Field label={t('learning.review.score', { max: props.maxScore })}>
            {(id) => (
              <input
                id={id}
                className={`${styles.input} cl-back`}
                inputMode="decimal"
                value={score}
                onChange={(e) => setScore(e.target.value)}
                aria-invalid={score !== '' && !scoreOk}
              />
            )}
          </Field>
          <Field label={t('learning.review.feedback')}>
            {(id) => (
              <textarea
                id={id}
                className={styles.textarea}
                value={feedback}
                maxLength={5000}
                onChange={(e) => setFeedback(e.target.value)}
                lang="my"
              />
            )}
          </Field>
          {revising ? (
            <Field label={t('learning.review.reason')} hint={t('learning.review.reasonRequired')}>
              {(id, d) => (
                <input
                  id={id}
                  aria-describedby={d}
                  className={styles.input}
                  value={reason}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          <button
            type="submit"
            className="cl-btn"
            disabled={save.pending || !scoreOk || (revising && reason.trim() === '')}
          >
            {t('learning.review.saveGrade')}
          </button>
          <Status state={save.state} />
        </form>
      )}
      {props.grade === null ? null : (
        <div className={styles.card}>
          <div className={styles.row}>
            <strong>
              {t('learning.grade.score', { score: props.grade.score, max: props.maxScore })}
            </strong>
            <Badge tone={props.grade.released ? 'ok' : 'warn'}>
              {props.grade.released
                ? t('learning.review.released')
                : t('learning.review.notReleased')}
            </Badge>
            {props.grade.released || props.release === null ? null : (
              <button
                type="button"
                className="cl-btn"
                disabled={rel.pending}
                onClick={() =>
                  rel.run(
                    () => (props.release as Act<[string]>)(props.grade?.gradeId ?? ''),
                    () => t('learning.manage.saved'),
                  )
                }
              >
                {t('learning.review.release')}
              </button>
            )}
          </div>
          <Status state={rel.state} />
          {props.revisions.length === 0 ? null : (
            <details>
              <summary>{t('learning.review.revisions')}</summary>
              <ol>
                {props.revisions.map((r) => (
                  <li key={r.revisionNo}>
                    {t('learning.review.revision', { n: r.revisionNo })}: {r.score}/{r.maxScore} ·{' '}
                    {formatInstant(r.gradedAt, locale)}
                    {r.reason === null ? '' : ` · ${r.reason}`}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
