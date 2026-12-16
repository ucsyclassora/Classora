import { pageMetadata } from '@/shared/i18n/page-title';
import {
  PageFailure,
  firstParam,
  pickYear,
  resolveLearningForPage,
  studentLabels,
} from '@/modules/learning';
import { GradingQueueView, createAdminLearningService } from '@/modules/administration';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function GradingQueuePage({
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
  const cursor = firstParam(sp.cursor);
  const admin = createAdminLearningService({ stats: deps.stats, classroom: deps.classroom });
  const queue = await admin.gradingQueue(ctx, year.id, {
    page: { limit: 25, ...(cursor === undefined ? {} : { cursor }) },
  });
  if (!queue.ok) return <PageFailure code={queue.error.code} message={queue.error.message} />;
  const titles: Record<string, string> = {};
  const list = await services.assignments.list(ctx, {
    academicYearId: year.id,
    page: { limit: 100 },
  });
  if (list.ok) for (const v of list.value.items) titles[v.assignment.id] = v.assignment.title;
  const labels = await studentLabels(
    deps,
    queue.value.items.map((r) => r.studentId),
  );
  const next =
    queue.value.nextCursor === null
      ? null
      : `/admin/learning/grading-queue?yearId=${year.id}&cursor=${encodeURIComponent(queue.value.nextCursor)}`;
  return (
    <GradingQueueView
      rows={queue.value.items}
      studentLabels={labels}
      titles={titles}
      nextHref={next}
    />
  );
}
