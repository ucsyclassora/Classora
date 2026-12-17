import { z } from 'zod';
import {
  appError,
  err,
  NOTIFICATION_TYPES,
  ok,
  type AppError,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type ClassroomPort,
  type Notification,
  type NotificationId,
  type NotificationType,
  type Result,
  type UserId,
} from '@/shared/contracts';
import { hashRequest, runIdempotent, type IdempotencyStore } from '@/platform/idempotency';
import { RATE_LIMIT_RULES, type RateLimiter } from '@/platform/rate-limit';
import { decodeCursor, encodeCursor } from './cursor';
import type { NotificationDirectory, NotificationRecord, NotificationRepository } from './ports';
import {
  PAYLOAD_MAX_BYTES,
  payloadBytes,
  type AnnouncementRequest,
  type MarkNotificationsReadRequest,
  type Preference,
} from './schemas';

export interface NotificationServiceDeps {
  repo: NotificationRepository;
  directory: NotificationDirectory;
  classroom: ClassroomPort;
  authz: Pick<AuthorizationService, 'requireApproved' | 'requirePermission' | 'assertYearWritable'>;
  audit: AuditService;
  rateLimiter: RateLimiter;
  idempotency: IdempotencyStore;
  now: () => Date;
  newId: () => string;
}

export interface NotifyInput {
  recipientId: UserId;
  type: NotificationType;
  entityType: string | null;
  entityId: string | null;
  payload: Record<string, string>;
  dedupeKey: string;
}

export interface AnnouncementResult {
  announcementId: string;
  recipients: number;
}

/** Allow-list per type. Anything not listed here can never be stored in a notification (D-024). */
const empty = z.object({}).strict();
const PAYLOADS: Record<NotificationType, z.ZodTypeAny> = {
  'account.requested': empty,
  'account.approved': empty,
  'account.rejected': empty,
  'account.suspended': empty,
  'assignment.published': empty,
  'assignment.due_soon': empty,
  'grade.released': empty,
  'event.created': empty,
  'event.reminder': z.object({ reminderId: z.string().uuid() }).strict(),
  'message.new': z
    .object({
      conversationId: z.string().uuid(),
      conversationType: z.enum(['class', 'subject', 'private']),
    })
    .strict(),
  announcement: z.object({ title: z.string(), body: z.string() }).strict(),
};

const uuidFromHash = (value: unknown): string => {
  const h = hashRequest(value);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const publicNotification = ({
  recipientId: _recipient,
  dedupeKey: _dedupe,
  ...rest
}: NotificationRecord): Notification => rest;

export function createNotificationService(deps: NotificationServiceDeps) {
  const { repo, directory, classroom, authz, audit, rateLimiter, idempotency, now, newId } = deps;

  /** Internal entry point used by event handlers and jobs. Never exposed over HTTP. */
  const notify = async (input: NotifyInput): Promise<'created' | 'duplicate' | 'skipped'> => {
    const payload = PAYLOADS[input.type].parse(input.payload) as Record<string, string>;
    if (!(await directory.isApproved(input.recipientId))) return 'skipped';
    const off = (await repo.getPreferences(input.recipientId)).some(
      (p) => p.category === input.type && p.channel === 'in_app' && !p.enabled,
    );
    if (off) return 'skipped';
    const created = await repo.insertIfAbsent({
      id: newId() as NotificationId,
      recipientId: input.recipientId,
      dedupeKey: input.dedupeKey,
      type: input.type,
      entityType: input.entityType,
      entityId: input.entityId,
      payload,
      createdAt: now().toISOString(),
      readAt: null,
    });
    return created ? 'created' : 'duplicate';
  };

  const preferencesFor = async (user: UserId): Promise<Preference[]> => {
    const saved = await repo.getPreferences(user);
    return NOTIFICATION_TYPES.map((category) => ({
      category,
      channel: 'in_app' as const,
      enabled:
        saved.find((p) => p.category === category && p.channel === 'in_app')?.enabled ?? true,
    }));
  };

  return {
    notify,

    /** Satisfies the schedule module's `ReminderNotifier` port without importing that module. */
    async reminderDue(input: {
      recipientId: UserId;
      reminderId: string;
      entityType: 'event' | 'assignment';
      entityId: string;
    }): Promise<void> {
      await notify({
        recipientId: input.recipientId,
        type: input.entityType === 'event' ? 'event.reminder' : 'assignment.due_soon',
        entityType: input.entityType,
        entityId: input.entityId,
        payload: input.entityType === 'event' ? { reminderId: input.reminderId } : {},
        dedupeKey: `reminder:${input.reminderId}`,
      });
    },

    /** T-1 */
    async list(
      ctx: AuthContext,
      page: { cursor?: string | undefined; limit: number },
    ): Promise<Result<{ items: Notification[]; nextCursor: string | null }, AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const before = page.cursor === undefined ? null : decodeCursor(page.cursor);
      if (page.cursor !== undefined && before === null) {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'cursor', issue: 'invalid' }],
          }),
        );
      }
      const rows = await repo.list(ctx.userId, { before, limit: page.limit + 1 });
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return ok({
        items: items.map(publicNotification),
        nextCursor: rows.length > page.limit && last !== undefined ? encodeCursor(last) : null,
      });
    },

    async unreadCount(ctx: AuthContext): Promise<Result<{ count: number }, AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      return ok({ count: await repo.countUnread(ctx.userId) });
    },

    /** T-2. Ids that are not the caller's are ignored, so they reveal nothing. */
    async markRead(
      ctx: AuthContext,
      input: MarkNotificationsReadRequest,
    ): Promise<Result<{ updated: number }, AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const at = now().toISOString();
      const updated =
        'ids' in input
          ? await repo.markRead(ctx.userId, input.ids, at)
          : await repo.markAllRead(ctx.userId, at);
      return ok({ updated });
    },

    /** T-3. Only the in-app channel exists in v1; every category defaults to on. */
    async getPreferences(ctx: AuthContext): Promise<Result<Preference[], AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      return ok(await preferencesFor(ctx.userId));
    },

    async putPreferences(
      ctx: AuthContext,
      items: Preference[],
    ): Promise<Result<Preference[], AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      if (items.some((p) => p.channel !== 'in_app')) {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'channel', issue: 'unsupported' }],
          }),
        );
      }
      await repo.upsertPreferences(ctx.userId, items);
      return ok(await preferencesFor(ctx.userId));
    },

    /**
     * T-4. With an Idempotency-Key the announcement id is derived from it, so a retry after a
     * partial fan-out fills the gaps without notifying anyone twice.
     */
    async announce(
      ctx: AuthContext,
      input: AnnouncementRequest,
      idempotencyKey: string | null,
    ): Promise<Result<AnnouncementResult & { replayed: boolean }, AppError>> {
      const permitted = authz.requirePermission(ctx, 'notifications.broadcast');
      if (!permitted.ok) return permitted;
      const year = await classroom.getActiveYear();
      if (year === null) {
        return err(appError('PRECONDITION_FAILED', 'notifications.no_active_year'));
      }
      const writable = await authz.assertYearWritable(year.id);
      if (!writable.ok) return writable;
      if (payloadBytes(input) >= PAYLOAD_MAX_BYTES) {
        return err(
          appError('VALIDATION_FAILED', 'notifications.announcement_too_large', {
            details: [{ path: 'body', issue: 'too_many_bytes' }],
          }),
        );
      }

      const send = async (
        announcementId: string,
      ): Promise<Result<{ status: number; body: AnnouncementResult }, AppError>> => {
        const limited = await rateLimiter.hit(RATE_LIMIT_RULES.adminMutation, ctx.userId);
        if (!limited.ok) return limited;
        await audit.record(ctx, {
          action: 'announcement.sent',
          targetType: 'announcement',
          targetId: announcementId,
          academicYearId: year.id,
        });
        let recipients = 0;
        for (const user of await directory.listYearMemberIds(year.id)) {
          if (user === ctx.userId) continue;
          const outcome = await notify({
            recipientId: user,
            type: 'announcement',
            entityType: 'announcement',
            entityId: announcementId,
            payload: { title: input.title, body: input.body },
            dedupeKey: `announcement:${announcementId}`,
          });
          if (outcome !== 'skipped') recipients += 1;
        }
        return ok({ status: 201, body: { announcementId, recipients } });
      };

      if (idempotencyKey === null) {
        const sent = await send(newId());
        return sent.ok ? ok({ ...sent.value.body, replayed: false }) : sent;
      }
      const outcome = await runIdempotent<AnnouncementResult>({
        store: idempotency,
        actorId: ctx.userId,
        scope: 'announcements.send',
        key: idempotencyKey,
        requestBody: input,
        execute: () => send(uuidFromHash({ actor: ctx.userId, key: idempotencyKey, input })),
      });
      return outcome.ok ? ok({ ...outcome.value.body, replayed: outcome.value.replayed }) : outcome;
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
