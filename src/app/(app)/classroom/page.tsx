import { pageMetadata } from '@/shared/i18n/page-title';
import { ClassroomPage, parseClassroomTab } from '@/modules/classroom';
import { createSubjectAction, updateClassroomAction } from './actions';
import { createYearAction } from '../academic-years/actions';

export const generateMetadata = () => pageMetadata('nav.classroom');

export const dynamic = 'force-dynamic';

export default async function Page(props: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await props.searchParams;
  return (
    <ClassroomPage
      tab={parseClassroomTab(Array.isArray(tab) ? tab[0] : tab)}
      updateClassroom={updateClassroomAction}
      createYear={createYearAction}
      createSubject={createSubjectAction}
    />
  );
}
