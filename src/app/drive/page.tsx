import { DriveScreen } from '@/modules/drive';

export default async function DriveRoute({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const { result } = await searchParams;
  return <DriveScreen result={result} />;
}
