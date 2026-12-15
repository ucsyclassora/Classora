import { ClassroomPage } from '@/modules/classroom';
import { updateClassroomAction } from './actions';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <ClassroomPage updateClassroom={updateClassroomAction} />;
}
