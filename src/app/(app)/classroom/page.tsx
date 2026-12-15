import { pageMetadata } from '@/shared/i18n/page-title';
import { ClassroomPage } from '@/modules/classroom';
import { updateClassroomAction } from './actions';

export const generateMetadata = () => pageMetadata('nav.classroom');

export const dynamic = 'force-dynamic';

export default function Page() {
  return <ClassroomPage updateClassroom={updateClassroomAction} />;
}
