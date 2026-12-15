import { pageMetadata } from '@/shared/i18n/page-title';
import {
  AssignmentsView,
  PageFailure,
  firstParam,
  pickYear,
  resolveLearningForPage,
  subjectOptions,
} from '@/modules/learning';

export const generateMetadata = () => pageMetadata('nav.assignments');

export const dynamic = 'force-dynamic';

export default async function AssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  const year = await pickYear(deps, firstParam(sp.yearId));
  if (year === null) return <PageFailure code="NOT_FOUND" message="learning.page.yearUnknown" />;
  const list = await services.assignments.list(ctx, {
    academicYearId: year.id,
    page: { limit: 50 },
  });
  if (!list.ok) return <PageFailure code={list.error.code} message={list.error.message} />;
  return (
    <AssignmentsView
      items={list.value.items}
      subjects={await subjectOptions(deps, year)}
      showDrafts={ctx.permissions.has('assignments.manage')}
    />
  );
}
