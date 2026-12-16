import { pageMetadata } from '@/shared/i18n/page-title';
import { AcademicYearDetailPage } from '@/modules/classroom';
import {
  activateYearAction,
  addMembershipAction,
  endMembershipAction,
  updateYearAction,
} from '../actions';

export const generateMetadata = () => pageMetadata('nav.years');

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
