import { pageMetadata } from '@/shared/i18n/page-title';
import { AccountStatusPage } from '@/modules/identity';
import { logoutAction, updateProfileAction } from '../actions';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMetadata('pageTitle.accountStatus');

export default function Page() {
  return <AccountStatusPage updateProfile={updateProfileAction} logout={logoutAction} />;
}
