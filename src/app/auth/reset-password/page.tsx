import { pageMetadata } from '@/shared/i18n/page-title';
import { ResetPasswordPage } from '@/modules/identity';
import { resetPasswordAction } from '../actions';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMetadata('pageTitle.reset');

export default function Page() {
  return <ResetPasswordPage reset={resetPasswordAction} />;
}
