import { BrandLogo } from '@/shared/ui';
import { HomeTagsScreen } from '@/modules/schedule';
import { loadViewer } from './chat/viewer';

export const dynamic = 'force-dynamic';

/**
 * Home: schedule tags + admin announcement tags for approved members. Visitors who are not signed in or not yet
 * approved keep the plain landing view. The tag data is authorized again on the server by each API it calls.
 */
export default async function HomePage() {
  const result = await loadViewer();
  return (
    <main style={{ padding: 24, display: 'grid', gap: 12, justifyItems: 'start' }}>
      <BrandLogo />
      <h1>Classora</h1>
      {result.status === 'ok' ? (
        <HomeTagsScreen />
      ) : (
        <p>Sign in with an approved account to see the schedule and announcements.</p>
      )}
    </main>
  );
}
