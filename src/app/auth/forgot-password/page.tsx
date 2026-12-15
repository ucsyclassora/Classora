import { pageMetadata } from '@/shared/i18n/page-title';
import { ForgotPasswordPage } from '@/modules/identity';
import { forgotPasswordAction } from '../actions';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMetadata('pageTitle.forgot');

export default function Page() {
  return <ForgotPasswordPage forgot={forgotPasswordAction} />;
}
