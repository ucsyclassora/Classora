import { pageMetadata } from '@/shared/i18n/page-title';
import { notFound } from 'next/navigation';
import { AttachmentList } from '@/modules/files';
import { LessonDetailView, PageFailure, resolveLearningForPage } from '@/modules/learning';
import { LessonId } from '@/shared/contracts';

export const generateMetadata = () => pageMetadata('nav.lessons');

export const dynamic = 'force-dynamic';

export default async function LessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const parsed = LessonId.safeParse((await params).lessonId);
  if (!parsed.success) notFound();
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  const lesson = await services.lessons.get(ctx, parsed.data);
  if (!lesson.ok) {
    if (lesson.error.code === 'NOT_FOUND') notFound();
    return <PageFailure code={lesson.error.code} message={lesson.error.message} />;
  }
  const subject = await deps.subjects.getSubject(lesson.value.lesson.subjectId);
  const assignments = await services.assignments.list(ctx, {
    academicYearId: lesson.value.lesson.academicYearId,
    subjectId: lesson.value.lesson.subjectId,
    page: { limit: 100 },
  });
  const linked = assignments.ok
    ? assignments.value.items
        .filter((a) => a.assignment.lessonId === parsed.data)
        .map((a) => ({ id: a.assignment.id, title: a.assignment.title }))
    : [];
  return (
    <LessonDetailView
      model={lesson.value}
      subjectName={subject?.name ?? ''}
      linkedAssignments={linked}
      attachments={<AttachmentList target={{ targetType: 'lesson', targetId: parsed.data }} />}
    />
  );
}
