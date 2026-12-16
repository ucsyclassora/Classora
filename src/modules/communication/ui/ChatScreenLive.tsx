'use client';
import { useMemo } from 'react';
import { createBrowserSupabaseClient } from '@/platform/supabase/browser-client';
import { createConversationSubscriber } from '../realtime';
import { ChatScreen } from './ChatScreen';

type Props = Omit<React.ComponentProps<typeof ChatScreen>, 'subscribe'>;

/**
 * ChatScreen wired to Supabase Realtime (signal-only channel `conv:<id>`; the UI refetches through the API).
 * A server component cannot pass a function prop, so the subscriber is built here, in the browser.
 * If the browser client cannot be created the screen simply keeps polling (the documented fallback).
 */
export function ChatScreenLive(props: Props) {
  const subscribe = useMemo(() => {
    try {
      return createConversationSubscriber(createBrowserSupabaseClient());
    } catch {
      return undefined;
    }
  }, []);
  return <ChatScreen {...props} {...(subscribe !== undefined ? { subscribe } : {})} />;
}
