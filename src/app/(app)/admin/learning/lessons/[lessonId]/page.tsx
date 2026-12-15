import { pageMetadata } from '@/shared/i18n/page-title';
import { notFound } from 'next/navigation';
import { AttachmentField } from '@/modules/files';
import { LessonEditor, PageFailure, resolveLearningForPage } from '@/modules/learning';
import { LessonId } from '@/shared/contracts';
import {
  addLessonLinkAction,
  deleteLessonAction,
  publishLessonAction,
  removeLessonResourceAction,
  unpublishLessonAction,
  updateLessonAction,
} from '../../actions';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function EditLessonPage({
  params,
}: {
  params: Promise<{ lessonId: string }>;
}) {
  const id = LessonId.safeParse((await params).lessonId);
  if (!id.success) notFound();
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  if (!ctx.permissions.has('lessons.manage'))
    return <PageFailure code="FORBIDDEN" message="auth.forbidden" />;
  const lesson = await services.lessons.get(ctx, id.data);
  if (!lesson.ok) {
    if (lesson.error.code === 'NOT_FOUND') notFound();
    return <PageFailure code={lesson.error.code} message={lesson.error.message} />;
  }
  const year = await deps.classroom.getYear(lesson.value.lesson.academicYearId);
  const subjects = (await deps.subjects.listSubjects(lesson.value.lesson.academicYearId)).map(
    (s) => ({ id: s.id, name: s.name }),
  );
  return (
    <LessonEditor
      model={lesson.value}
      subjects={subjects}
      readOnly={year === null || year.status !== 'active'}
      save={updateLessonAction.bind(null, id.data)}
      publish={publishLessonAction.bind(null, id.data)}
      unpublish={unpublishLessonAction.bind(null, id.data)}
      remove={deleteLessonAction.bind(null, id.data)}
      addLink={addLessonLinkAction.bind(null, id.data)}
      removeResource={removeLessonResourceAction.bind(null, id.data)}
      attachments={
        <AttachmentField
          target={{ targetType: 'lesson', targetId: id.data }}
          purpose="lesson_resource"
          subjectId={lesson.value.lesson.subjectId}
          sharedTarget
          readOnly={year === null || year.status !== 'active'}
        />
      }
    />
  );
}
