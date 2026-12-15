import { pageMetadata } from '@/shared/i18n/page-title';
import { AdminAccountDetailPage } from '@/modules/identity';
import { changeRoleAction, setAccountStatusAction, setAdminPermissionAction } from '../../actions';

export const generateMetadata = () => pageMetadata('nav.adminAccounts');

export const dynamic = 'force-dynamic';

export default async function Page(props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params;
  return (
    <AdminAccountDetailPage
      userId={userId}
      setStatus={setAccountStatusAction}
      changeRole={changeRoleAction}
      setPermission={setAdminPermissionAction}
    />
  );
}
