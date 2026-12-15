/**
 * Signal-only Realtime subscription for the ACTIVE conversation (RLS_POLICY_DESIGN §7:
 * private channel `conv:<id>`). A signal never carries content; the UI refetches through the API.
 * The minimal interfaces below are the subset of supabase-js that is used.
 */
import { RealtimeMessageSignal, type ConversationId } from '@/shared/contracts';

export interface RealtimeChannelLike {
  on(
    type: 'broadcast',
    filter: { event: string },
    callback: (message: { payload?: unknown }) => void,
  ): RealtimeChannelLike;
  subscribe(callback?: (status: string) => void): unknown;
}

export interface RealtimeClientLike {
  channel(name: string, options: { config: { private: boolean } }): RealtimeChannelLike;
  removeChannel(channel: RealtimeChannelLike): unknown;
  realtime: { setAuth(): Promise<unknown> | void };
}

export type ConnectionStatus = 'connected' | 'disconnected';

export type ConversationSubscriber = (
  conversationId: ConversationId,
  handlers: { onSignal: () => void; onStatus: (status: ConnectionStatus) => void },
) => () => void;

export const conversationTopic = (id: ConversationId): string => `conv:${id}`;

export function createConversationSubscriber(client: RealtimeClientLike): ConversationSubscriber {
  return (conversationId, handlers) => {
    let closed = false;
    let channel: RealtimeChannelLike | null = null;

    const join = async () => {
      await client.realtime.setAuth(); // private channels authorize with the current session token
      if (closed) return; // switched away while authenticating: never join
      const onBroadcast = ({ payload }: { payload?: unknown }) => {
        const signal = RealtimeMessageSignal.safeParse(payload);
        if (!closed && signal.success && signal.data.conversationId === conversationId) {
          handlers.onSignal();
        }
      };
      // `message.updated` covers edits and deletes (the signal never carries content; the UI refetches).
      channel = client.channel(conversationTopic(conversationId), { config: { private: true } });
      channel
        .on('broadcast', { event: 'message.created' }, onBroadcast)
        .on('broadcast', { event: 'message.updated' }, onBroadcast)
        .subscribe((status) => {
          if (closed) return;
          handlers.onStatus(status === 'SUBSCRIBED' ? 'connected' : 'disconnected');
        });
    };
    join().catch(() => {
      if (!closed) handlers.onStatus('disconnected');
    });

    return () => {
      closed = true;
      if (channel !== null) void client.removeChannel(channel);
      channel = null;
    };
  };
}
