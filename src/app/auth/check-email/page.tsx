import { pageMetadata } from '@/shared/i18n/page-title';
import { CheckEmailPage } from '@/modules/identity';
import { resendConfirmationAction } from '../actions';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMetadata('pageTitle.checkEmail');

export default function Page() {
  return <CheckEmailPage resend={resendConfirmationAction} />;
}
