import { pageMetadata } from '@/shared/i18n/page-title';
import { ChatScreenLive, SectionShell } from '@/modules/communication';
import { Unavailable } from './denied';
import { loadViewer } from './viewer';

export const generateMetadata = () => pageMetadata('nav.chat');

export const dynamic = 'force-dynamic';

export default async function ChatPage(props: {
  searchParams: Promise<{ c?: string | string[] }>;
}) {
  const [result, params] = await Promise.all([loadViewer(), props.searchParams]);
  const initial = typeof params.c === 'string' ? params.c : undefined;
  return (
    <SectionShell currentPath="/chat">
      {result.status === 'ok' ? (
        <ChatScreenLive viewer={result.viewer} initialConversationId={initial} />
      ) : (
        <Unavailable kind={result.status} />
      )}
    </SectionShell>
  );
}
