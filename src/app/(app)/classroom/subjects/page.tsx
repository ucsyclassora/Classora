import { pageMetadata } from '@/shared/i18n/page-title';
import { SubjectsPage } from '@/modules/classroom';
import { createSubjectAction } from '../actions';

export const generateMetadata = () => pageMetadata('nav.classroom');

export const dynamic = 'force-dynamic';

export default function Page() {
  return <SubjectsPage createSubject={createSubjectAction} />;
}
