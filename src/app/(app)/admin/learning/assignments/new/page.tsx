import { pageMetadata } from '@/shared/i18n/page-title';
import { AttachmentSaveFirst } from '@/modules/files';
import {
  AssignmentEditor,
  PageFailure,
  firstParam,
  pickYear,
  resolveLearningForPage,
  subjectOptions,
} from '@/modules/learning';
import { createAssignmentAction } from '../../actions';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function NewAssignmentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps } = rt.value;
  if (!ctx.permissions.has('assignments.manage'))
    return <PageFailure code="FORBIDDEN" message="auth.forbidden" />;
  const year = await pickYear(deps, firstParam(sp.yearId));
  if (year === null) return <PageFailure code="NOT_FOUND" message="learning.page.yearUnknown" />;
  return (
    <AssignmentEditor
      model={null}
      attachments={<AttachmentSaveFirst />}
      subjects={await subjectOptions(deps, year)}
      readOnly={year.status !== 'active'}
      save={createAssignmentAction.bind(null, year.id)}
    />
  );
}
