import { pageMetadata } from '@/shared/i18n/page-title';
import {
  ManageAssignmentList,
  PageFailure,
  firstParam,
  pickYear,
  resolveLearningForPage,
  subjectOptions,
} from '@/modules/learning';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function ManageAssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  if (!ctx.permissions.has('assignments.manage'))
    return <PageFailure code="FORBIDDEN" message="auth.forbidden" />;
  const year = await pickYear(deps, firstParam(sp.yearId));
  if (year === null) return <PageFailure code="NOT_FOUND" message="learning.page.yearUnknown" />;
  const list = await services.assignments.list(ctx, {
    academicYearId: year.id,
    page: { limit: 100 },
  });
  if (!list.ok) return <PageFailure code={list.error.code} message={list.error.message} />;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <a
        className="cl-btn"
        style={{ justifySelf: 'start' }}
        href={`/admin/learning/assignments/new?yearId=${year.id}`}
      >
        +
      </a>
      <ManageAssignmentList
        items={list.value.items}
        subjects={await subjectOptions(deps, year)}
        basePath="/admin/learning/assignments"
      />
    </div>
  );
}
