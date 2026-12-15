import { SubjectsPage } from '@/modules/classroom';
import { createSubjectAction } from '../actions';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <SubjectsPage createSubject={createSubjectAction} />;
}
