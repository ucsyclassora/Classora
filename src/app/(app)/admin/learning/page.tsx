import { pageMetadata } from '@/shared/i18n/page-title';
import { PageFailure, pickYear, firstParam, resolveLearningForPage } from '@/modules/learning';
import { LearningDashboardView, createAdminLearningService } from '@/modules/administration';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function AdminLearningPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  // The learning runtime supplies the request-scoped dependencies (stats reader, classroom); the dashboard service
  // itself lives in the administration module and applies its own per-card permission gates.
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  const year = await pickYear(deps, firstParam(sp.yearId));
  if (year === null) return <PageFailure code="NOT_FOUND" message="learning.page.yearUnknown" />;
  const admin = createAdminLearningService({ stats: deps.stats, classroom: deps.classroom });
  const dashboard = await admin.dashboard(ctx, year.id);
  if (!dashboard.ok)
    return <PageFailure code={dashboard.error.code} message={dashboard.error.message} />;
  const titles: Record<string, string> = {};
  if (ctx.permissions.has('assignments.manage')) {
    const list = await services.assignments.list(ctx, {
      academicYearId: year.id,
      page: { limit: 100 },
    });
    if (list.ok) for (const v of list.value.items) titles[v.assignment.id] = v.assignment.title;
  }
  return (
    <LearningDashboardView
      dashboard={dashboard.value}
      titles={titles}
      canOpenQueue={ctx.permissions.has('grades.manage')}
    />
  );
}
