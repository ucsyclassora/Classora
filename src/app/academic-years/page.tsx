import { AcademicYearsPage } from '@/modules/classroom';
import { createYearAction } from './actions';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <AcademicYearsPage createYear={createYearAction} />;
}
