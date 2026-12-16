import { pageMetadata } from '@/shared/i18n/page-title';
import { notFound } from 'next/navigation';
import { AttachmentList } from '@/modules/files';
import { AssignmentDetailView, PageFailure, resolveLearningForPage } from '@/modules/learning';
import { AssignmentId } from '@/shared/contracts';
import { submitAction } from '../actions';

export const generateMetadata = () => pageMetadata('nav.assignments');

export const dynamic = 'force-dynamic';

export default async function AssignmentPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const parsed = AssignmentId.safeParse((await params).assignmentId);
  if (!parsed.success) notFound();
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  const view = await services.assignments.get(ctx, parsed.data);
  if (!view.ok) {
    if (view.error.code === 'NOT_FOUND') notFound();
    return <PageFailure code={view.error.code} message={view.error.message} />;
  }
  const a = view.value.assignment;
  // Own submission + released grades. Staff who are not enrolled simply see none (the service answers NOT_FOUND).
  const mine = await services.submissions.getMine(ctx, a.id);
  const grades = mine.ok ? await services.grades.myGradesForAssignment(ctx, a.id) : null;
  const subject = await deps.subjects.getSubject(a.subjectId);
  const lesson = a.lessonId === null ? null : await services.lessons.get(ctx, a.lessonId);
  const bound = submitAction.bind(null, a.id);
  const versions = mine.ok ? (mine.value.submission?.versions ?? []) : [];
  const versionAttachments = Object.fromEntries(
    versions.map((v) => [
      v.id,
      <AttachmentList key={v.id} target={{ targetType: 'submission_version', targetId: v.id }} />,
    ]),
  );
  return (
    <AssignmentDetailView
      model={view.value}
      subjectName={subject?.name ?? ''}
      lessonLink={
        lesson !== null && lesson.ok
          ? { id: lesson.value.lesson.id, title: lesson.value.lesson.title }
          : null
      }
      versions={versions}
      attachments={<AttachmentList target={{ targetType: 'assignment', targetId: a.id }} />}
      versionAttachments={versionAttachments}
      grades={grades !== null && grades.ok ? grades.value : []}
      submit={mine.ok ? bound : null}
    />
  );
}
