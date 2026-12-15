import { AdminAccountDetailPage } from '@/modules/identity';
import { changeRoleAction, setAccountStatusAction, setAdminPermissionAction } from '../../actions';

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
