import { AcademicYearDetailPage } from '@/modules/classroom';
import { activateYearAction, addMembershipAction, endMembershipAction, updateYearAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Page(props: { params: Promise<{ yearId: string }> }) {
  const { yearId } = await props.params;
  return (
    <AcademicYearDetailPage
      yearId={yearId}
      updateYear={updateYearAction}
      activateYear={activateYearAction}
      addMembership={addMembershipAction}
      endMembership={endMembershipAction}
    />
  );
}
