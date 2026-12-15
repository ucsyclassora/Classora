import { pageMetadata } from '@/shared/i18n/page-title';
import { SectionShell } from '@/modules/communication';
import { NotificationsScreen } from '@/modules/notifications';
import { Unavailable } from '../chat/denied';
import { loadViewer } from '../chat/viewer';

export const generateMetadata = () => pageMetadata('nav.notifications');

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const result = await loadViewer();
  return (
    <SectionShell currentPath="/notifications">
      {result.status === 'ok' ? (
        <NotificationsScreen viewer={result.viewer} />
      ) : (
        <Unavailable kind={result.status} />
      )}
    </SectionShell>
  );
}
