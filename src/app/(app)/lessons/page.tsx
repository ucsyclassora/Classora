import { pageMetadata } from '@/shared/i18n/page-title';
import {
  LessonsView,
  PageFailure,
  firstParam,
  pickYear,
  resolveLearningForPage,
  subjectOptions,
} from '@/modules/learning';
import { SubjectId } from '@/shared/contracts';

export const generateMetadata = () => pageMetadata('nav.lessons');

export const dynamic = 'force-dynamic';

export default async function LessonsPage({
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
  const subjectId = SubjectId.safeParse(firstParam(sp.subjectId));
  const lessons = await services.lessons.list(ctx, {
    academicYearId: year.id,
    ...(subjectId.success ? { subjectId: subjectId.data } : {}),
    page: { limit: 50 },
  });
  if (!lessons.ok) return <PageFailure code={lessons.error.code} message={lessons.error.message} />;
  return (
    <LessonsView
      lessons={lessons.value.items}
      subjects={await subjectOptions(deps, year)}
      selectedSubjectId={subjectId.success ? subjectId.data : null}
      yearId={year.id}
      showDrafts={ctx.permissions.has('lessons.manage')}
    />
  );
}
