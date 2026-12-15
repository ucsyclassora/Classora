import 'server-only';
import { randomUUID } from 'node:crypto';
import { getAuthorizationService } from '@/platform/authz/server';
import { getAuditService } from '@/platform/audit/server';
import { createSupabaseIdempotencyStore } from '@/platform/idempotency/server';
import { createInMemoryRateLimiter, type RateLimiter } from '@/platform/rate-limit';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import {
  createServerNotificationDirectory,
  insertNotificationAsServer,
  listAnnouncementAudience,
} from './adapters/ops-notification-writer';
import { createSupabaseNotificationRepository } from './adapters/supabase-notification-repository';
import { createNotificationService, type NotificationService } from './service';

declare global {
  var __classoraNotificationRateLimiter: RateLimiter | undefined;
}
const rateLimiter = (): RateLimiter =>
  (globalThis.__classoraNotificationRateLimiter ??= createInMemoryRateLimiter());

/** Per-request composition root. The service uses the caller's user-scoped client; only the insert/directory use the service role. */
export async function getNotificationService(): Promise<NotificationService> {
  return createNotificationService({
    repo: createSupabaseNotificationRepository(
      await createServerSupabaseClient(),
      insertNotificationAsServer,
    ),
    directory: createServerNotificationDirectory(),
    classroom: await getClassroomPort(),
    authz: await getAuthorizationService(),
    audit: getAuditService(),
    rateLimiter: rateLimiter(),
    idempotency: createSupabaseIdempotencyStore(),
    now: () => new Date(),
    newId: () => randomUUID(),
  });
}

/** Resolver for `createNotificationHandlers`. */
export async function getNotificationRequestDeps() {
  return { authz: await getAuthorizationService(), notifications: await getNotificationService() };
}

const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

/**
 * Fan-out for a published announcement (`notifyMembers`). Metadata-light: title and a short excerpt only (payload < 2 KiB).
 * Idempotent per recipient via the dedupe key, so a retry never notifies anyone twice. The author is not notified.
 */
export async function notifyAnnouncementPublished(a: {
  id: string;
  academicYearId: string;
  authorId: string;
  audience: 'class' | 'subject';
  subjectId: string | null;
  title: string;
  body: string;
}): Promise<void> {
  const service = await getNotificationService();
  const recipients = await listAnnouncementAudience(a.academicYearId, a.audience, a.subjectId);
  for (const recipientId of recipients) {
    if (recipientId === a.authorId) continue;
    await service.notify({
      recipientId,
      type: 'announcement',
      entityType: 'announcement',
      entityId: a.id,
      payload: { title: clip(a.title, 120), body: clip(a.body, 300) },
      dedupeKey: `announcement:${a.id}`,
    });
  }
}
