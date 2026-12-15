import { MyAccountPage } from '@/modules/identity';
import { logoutAction, logoutAllAction, updateProfileAction } from '../actions';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <MyAccountPage updateProfile={updateProfileAction} logout={logoutAction} logoutAll={logoutAllAction} />;
}
