import { pageMetadata } from '@/shared/i18n/page-title';
import { MyAccountPage } from '@/modules/identity';
import { logoutAction, logoutAllAction, updateProfileAction } from '../../../accounts/actions';

export const generateMetadata = () => pageMetadata('nav.account');

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <MyAccountPage
      updateProfile={updateProfileAction}
      logout={logoutAction}
      logoutAll={logoutAllAction}
    />
  );
}
