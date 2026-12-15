import { AdminAccountsPage } from '@/modules/identity';

export const dynamic = 'force-dynamic';

export default async function Page(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AdminAccountsPage searchParams={await props.searchParams} />;
}
