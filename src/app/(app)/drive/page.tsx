import { pageMetadata } from '@/shared/i18n/page-title';
import { DriveScreen } from '@/modules/drive';

export const generateMetadata = () => pageMetadata('nav.drive');

export default async function DriveRoute({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; personal?: string }>;
}) {
  const { result, personal } = await searchParams;
  return <DriveScreen result={result} personalResult={personal} />;
}
