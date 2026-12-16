import { pageMetadata } from '@/shared/i18n/page-title';
import { SectionShell } from '@/modules/communication';
import { CalendarScreen } from '@/modules/schedule';
import { Unavailable } from '../chat/denied';
import { loadViewer } from '../chat/viewer';

export const generateMetadata = () => pageMetadata('nav.calendar');

export const dynamic = 'force-dynamic';

export default async function CalendarPage(props: {
  searchParams: Promise<{ e?: string | string[] }>;
}) {
  const [result, params] = await Promise.all([loadViewer(), props.searchParams]);
  const initial = typeof params.e === 'string' ? params.e : undefined;
  return (
    <SectionShell currentPath="/calendar">
      {result.status === 'ok' ? (
        <CalendarScreen viewer={result.viewer} initialEventId={initial} />
      ) : (
        <Unavailable kind={result.status} />
      )}
    </SectionShell>
  );
}
