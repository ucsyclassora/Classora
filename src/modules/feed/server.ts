import 'server-only';
import { headers } from 'next/headers';
import { getAuthorizationService } from '@/platform/authz/server';
import { notifyAnnouncementPublished } from '@/modules/notifications';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { createSupabaseFeedRepository } from './adapters/supabase-feed-repository';
import type { FeedRuntime } from './runtime-types';
import { createFeedService } from './service';

async function syntheticRequest(): Promise<Request> {
  return new Request('http://classora.internal/', { headers: new Headers(await headers()) });
}

/** Per-request composition root for the feed module (user-scoped Supabase client: RLS applies). */
export async function getFeedRuntime(): Promise<FeedRuntime> {
  return {
    service: createFeedService({
      repo: createSupabaseFeedRepository(await createServerSupabaseClient()),
      onPublished: notifyAnnouncementPublished,
    }),
    async authContext() {
      return (await getAuthorizationService()).getContext(await syntheticRequest());
    },
  };
}
