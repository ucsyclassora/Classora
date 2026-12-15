import { pageMetadata } from '@/shared/i18n/page-title';
import { notFound } from 'next/navigation';
import { AttachmentList } from '@/modules/files';
import {
  PageFailure,
  SubmissionReview,
  SubmissionsTable,
  firstParam,
  resolveLearningForPage,
  studentLabels,
} from '@/modules/learning';
import { AssignmentId, UserId } from '@/shared/contracts';
import { gradeVersionAction, releaseGradeAction } from '../../../actions';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function SubmissionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ assignmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const id = AssignmentId.safeParse((await params).assignmentId);
  if (!id.success) notFound();
  const sp = await searchParams;
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  const assignment = await services.assignments.get(ctx, id.data);
  if (!assignment.ok) {
    if (assignment.error.code === 'NOT_FOUND') notFound();
    return <PageFailure code={assignment.error.code} message={assignment.error.message} />;
  }
  const base = `/admin/learning/assignments/${id.data}/submissions`;
  const student = UserId.safeParse(firstParam(sp.student));

  if (student.success) {
    const found = await services.submissions.listForAssignment(ctx, id.data, {
      studentId: student.data,
      page: { limit: 1 },
    });
    if (!found.ok) return <PageFailure code={found.error.code} message={found.error.message} />;
    const submission = found.value.items[0];
    if (
      submission === undefined ||
      submission.versions === undefined ||
      submission.versions.length === 0
    )
      notFound();
    const latest = submission.versions[submission.versions.length - 1];
    const grade = latest === undefined ? null : await services.grades.getForVersion(ctx, latest.id);
    const current = grade !== null && grade.ok ? grade.value : null;
    const revisions =
      current === null ? null : await services.grades.listRevisions(ctx, current.id);
    const labels = await studentLabels(deps, [student.data]);
    return (
      <SubmissionReview
        studentLabel={labels[student.data] ?? ''}
        versions={submission.versions}
        attachments={Object.fromEntries(
          submission.versions.map((v) => [
            v.id,
            <AttachmentList
              key={v.id}
              target={{ targetType: 'submission_version', targetId: v.id }}
            />,
          ]),
        )}
        maxScore={assignment.value.assignment.maxScore}
        isOwnWork={student.data === ctx.userId}
        grade={
          current === null || latest === undefined
            ? null
            : {
                gradeId: current.id,
                released: current.released,
                revisionNo: current.revisionNo,
                score: current.score,
                feedback: current.feedback,
                versionNo: latest.versionNo,
              }
        }
        revisions={
          revisions !== null && revisions.ok
            ? revisions.value.map((r) => ({
                revisionNo: r.revisionNo,
                score: r.score,
                maxScore: r.maxScore,
                reason: r.reason,
                gradedAt: r.gradedAt,
              }))
            : []
        }
        gradeVersion={gradeVersionAction.bind(null, id.data)}
        release={
          ctx.permissions.has('grades.release') ? releaseGradeAction.bind(null, id.data) : null
        }
      />
    );
  }

  const cursor = firstParam(sp.cursor);
  const page = await services.submissions.listForAssignment(ctx, id.data, {
    page: { limit: 30, ...(cursor === undefined ? {} : { cursor }) },
  });
  if (!page.ok) return <PageFailure code={page.error.code} message={page.error.message} />;
  const labels = await studentLabels(
    deps,
    page.value.items.map((s) => s.studentId),
  );
  const rows = page.value.items.map((s) => {
    const last = s.versions?.[s.versions.length - 1];
    return {
      studentId: s.studentId,
      studentLabel: labels[s.studentId] ?? '',
      latestVersionNo: s.latestVersionNo,
      submittedAt: last?.submittedAt ?? null,
      isLate: last?.isLate ?? false,
    };
  });
  const next =
    page.value.nextCursor === null
      ? null
      : `${base}?cursor=${encodeURIComponent(page.value.nextCursor)}`;
  return <SubmissionsTable rows={rows} basePath={base} nextHref={next} />;
}
