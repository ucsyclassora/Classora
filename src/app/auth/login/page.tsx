import { pageMetadata } from '@/shared/i18n/page-title';
import { LoginPage } from '@/modules/identity';
import { loginAction } from '../actions';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMetadata('pageTitle.login');

export default async function Page(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const searchParams = await props.searchParams;
  const next = typeof searchParams.next === 'string' ? searchParams.next : null;
  return <LoginPage login={loginAction.bind(null, next)} searchParams={searchParams} />;
}
