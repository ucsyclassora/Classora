import { pageMetadata } from '@/shared/i18n/page-title';
import { notFound } from 'next/navigation';
import { AttachmentField } from '@/modules/files';
import { AssignmentEditor, PageFailure, resolveLearningForPage } from '@/modules/learning';
import { AssignmentId } from '@/shared/contracts';
import {
  closeAssignmentAction,
  publishAssignmentAction,
  reopenAssignmentAction,
  updateAssignmentAction,
} from '../../actions';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function EditAssignmentPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const id = AssignmentId.safeParse((await params).assignmentId);
  if (!id.success) notFound();
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  if (!ctx.permissions.has('assignments.manage'))
    return <PageFailure code="FORBIDDEN" message="auth.forbidden" />;
  const view = await services.assignments.get(ctx, id.data);
  if (!view.ok) {
    if (view.error.code === 'NOT_FOUND') notFound();
    return <PageFailure code={view.error.code} message={view.error.message} />;
  }
  const year = await deps.classroom.getYear(view.value.assignment.academicYearId);
  const subjects = (await deps.subjects.listSubjects(view.value.assignment.academicYearId)).map(
    (s) => ({ id: s.id, name: s.name }),
  );
  return (
    <AssignmentEditor
      model={view.value}
      subjects={subjects}
      readOnly={year === null || year.status !== 'active'}
      save={updateAssignmentAction.bind(null, id.data)}
      publish={publishAssignmentAction.bind(null, id.data)}
      close={closeAssignmentAction.bind(null, id.data)}
      reopen={reopenAssignmentAction.bind(null, id.data)}
      attachments={
        <AttachmentField
          target={{ targetType: 'assignment', targetId: id.data }}
          purpose="assignment_resource"
          subjectId={view.value.assignment.subjectId}
          sharedTarget
          readOnly={year === null || year.status !== 'active'}
        />
      }
    />
  );
}
