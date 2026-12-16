import { pageMetadata } from '@/shared/i18n/page-title';
import { SubjectDetailPage } from '@/modules/classroom';
import { enrollAllAction, setEnrollmentsAction, updateSubjectAction } from '../../actions';

export const generateMetadata = () => pageMetadata('nav.classroom');

export const dynamic = 'force-dynamic';

export default async function Page(props: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await props.params;
  return (
    <SubjectDetailPage
      subjectId={subjectId}
      updateSubject={updateSubjectAction}
      setEnrollments={setEnrollmentsAction}
      enrollAll={enrollAllAction}
    />
  );
}
