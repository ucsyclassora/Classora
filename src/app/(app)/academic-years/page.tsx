import { pageMetadata } from '@/shared/i18n/page-title';
import { AcademicYearsPage } from '@/modules/classroom';
import { createYearAction } from './actions';

export const generateMetadata = () => pageMetadata('nav.years');

export const dynamic = 'force-dynamic';

export default function Page() {
  return <AcademicYearsPage createYear={createYearAction} />;
}
