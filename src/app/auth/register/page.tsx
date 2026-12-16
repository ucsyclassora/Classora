import { pageMetadata } from '@/shared/i18n/page-title';
import { RegisterPage } from '@/modules/identity';
import { registerAction } from '../actions';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMetadata('pageTitle.register');

export default function Page() {
  return <RegisterPage register={registerAction} />;
}
