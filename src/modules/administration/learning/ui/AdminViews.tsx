'use client';
import Link from 'next/link';
import { formatInstant } from '@/shared/i18n';
import { EmptyState } from '@/shared/ui';
import { useAdminLearningT } from '../i18n/useAdminLearningT';
import type { AdminLearningKey } from '../i18n/messages';
import type { AssignmentProgressRow, GradingQueueRow, LearningDashboard } from '../services/types';
import styles from './admin.module.css';

function Hidden() {
  const { t } = useAdminLearningT();
  return <p className={styles.muted}>{t('adminLearning.cardHidden')}</p>;
}

function Stats(props: { items: readonly { label: string; value: number }[] }) {
  return (
    <dl className={styles.dl}>
      {props.items.map((i) => (
        <div key={i.label} style={{ display: 'contents' }}>
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LearningDashboardView(props: {
  dashboard: LearningDashboard;
  titles: Readonly<Record<string, string>>;
  canOpenQueue: boolean;
}) {
  const { t } = useAdminLearningT();
  const d = props.dashboard;
  const rows: readonly AssignmentProgressRow[] = d.progress ?? [];
  return (
    <section className={styles.page} aria-labelledby="adm-h">
      <h1 id="adm-h" className={styles.title}>
        {t('adminLearning.title')} · {d.year.label}
      </h1>
      {d.readOnly ? (
        <p role="status" className={`${styles.badge} ${styles.warn}`}>
          {t('adminLearning.archivedYear')}
        </p>
      ) : null}
      <p className={styles.muted}>{t('adminLearning.aggregatesOnly')}</p>
      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="c-lessons">
          <h2 id="c-lessons">{t('adminLearning.lessonsCard')}</h2>
          {d.lessons === null ? (
            <Hidden />
          ) : (
            <Stats
              items={[
                { label: t('adminLearning.draft'), value: d.lessons.draft },
                { label: t('adminLearning.published'), value: d.lessons.published },
              ]}
            />
          )}
          <Link className={styles.link} href="/admin/learning/lessons">
            {t('adminLearning.manageLessons')}
          </Link>
        </section>
        <section className={styles.card} aria-labelledby="c-asg">
          <h2 id="c-asg">{t('adminLearning.assignmentsCard')}</h2>
          {d.assignments === null ? (
            <Hidden />
          ) : (
            <Stats
              items={[
                { label: t('adminLearning.draft'), value: d.assignments.draft },
                { label: t('adminLearning.published'), value: d.assignments.published },
                { label: t('adminLearning.closed'), value: d.assignments.closed },
              ]}
            />
          )}
          <Link className={styles.link} href="/admin/learning/assignments">
            {t('adminLearning.manageAssignments')}
          </Link>
        </section>
        <section className={styles.card} aria-labelledby="c-grade">
          <h2 id="c-grade">{t('adminLearning.gradingCard')}</h2>
          {d.grading === null ? (
            <Hidden />
          ) : (
            <Stats
              items={[
                { label: t('adminLearning.ungraded'), value: d.grading.ungraded },
                { label: t('adminLearning.unreleased'), value: d.grading.unreleased },
                { label: t('adminLearning.stale'), value: d.grading.stale },
              ]}
            />
          )}
          {props.canOpenQueue ? (
            <a className={styles.link} href="/admin/learning/grading-queue">
              {t('adminLearning.openQueue')}
            </a>
          ) : null}
        </section>
      </div>
      <section className={styles.card} aria-labelledby="c-progress">
        <h2 id="c-progress">{t('adminLearning.progressCard')}</h2>
        {d.progress === null ? (
          <Hidden />
        ) : rows.length === 0 ? (
          <p className={styles.muted}>{t('adminLearning.noProgress')}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col">{t('adminLearning.submitted')}</th>
                  <th scope="col">{t('adminLearning.graded')}</th>
                  <th scope="col">{t('adminLearning.released')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.assignmentId}>
                    <th scope="row">
                      {props.titles[r.assignmentId] ?? r.assignmentId.slice(0, 8)}
                    </th>
                    <td>{r.submittedStudents}</td>
                    <td>{r.latestVersionsGraded}</td>
                    <td>{r.latestVersionsReleased}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

export function GradingQueueView(props: {
  rows: readonly GradingQueueRow[];
  studentLabels: Readonly<Record<string, string>>;
  titles: Readonly<Record<string, string>>;
  nextHref: string | null;
}) {
  const { t, locale } = useAdminLearningT();
  if (props.rows.length === 0) return <EmptyState title={t('adminLearning.queueEmpty')} />;
  return (
    <section className={styles.page} aria-labelledby="q-h">
      <h1 id="q-h" className={styles.title}>
        {t('adminLearning.queueTitle')}
      </h1>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('adminLearning.queueStudent')}</th>
              <th scope="col" />
              <th scope="col">{t('adminLearning.queueState')}</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {props.rows.map((r) => (
              <tr key={r.submissionVersionId}>
                <td>{props.studentLabels[r.studentId] ?? r.studentId.slice(0, 8)}</td>
                <td>
                  {props.titles[r.assignmentId] ?? ''} ·{' '}
                  {t('adminLearning.queueVersion', { versionNo: r.versionNo })}
                  {r.isLate ? (
                    <>
                      {' '}
                      <span className={`${styles.badge} ${styles.warn}`}>
                        {t('adminLearning.late')}
                      </span>
                    </>
                  ) : null}
                  <div className={styles.muted}>{formatInstant(r.submittedAt, locale)}</div>
                </td>
                <td>{t(`adminLearning.state.${r.state}` as AdminLearningKey)}</td>
                <td>
                  <a
                    className={styles.link}
                    href={`/admin/learning/assignments/${r.assignmentId}/submissions?student=${r.studentId}`}
                  >
                    {t('adminLearning.review')}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {props.nextHref === null ? null : (
        <a className={styles.link} href={props.nextHref}>
          {t('adminLearning.nextPage')}
        </a>
      )}
    </section>
  );
}
