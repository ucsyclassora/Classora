import { pageMetadata } from '@/shared/i18n/page-title';
import {
  ManageLessonList,
  PageFailure,
  firstParam,
  pickYear,
  resolveLearningForPage,
  subjectOptions,
} from '@/modules/learning';

export const generateMetadata = () => pageMetadata('nav.adminLearning');

export const dynamic = 'force-dynamic';

export default async function ManageLessonsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rt = await resolveLearningForPage();
  if (!rt.ok) return <PageFailure code={rt.error.code} message={rt.error.message} />;
  const { ctx, deps, services } = rt.value;
  if (!ctx.permissions.has('lessons.manage'))
    return <PageFailure code="FORBIDDEN" message="auth.forbidden" />;
  const year = await pickYear(deps, firstParam(sp.yearId));
  if (year === null) return <PageFailure code="NOT_FOUND" message="learning.page.yearUnknown" />;
  const lessons = await services.lessons.list(ctx, {
    academicYearId: year.id,
    page: { limit: 100 },
  });
  if (!lessons.ok) return <PageFailure code={lessons.error.code} message={lessons.error.message} />;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <a
        className="cl-btn"
        style={{ justifySelf: 'start' }}
        href={`/admin/learning/lessons/new?yearId=${year.id}`}
      >
        +
      </a>
      <ManageLessonList
        lessons={lessons.value.items}
        subjects={await subjectOptions(deps, year)}
        basePath="/admin/learning/lessons"
      />
    </div>
  );
}
