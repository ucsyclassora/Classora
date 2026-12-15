/**
 * Request shapes for catalog endpoints that have no schema in `@/shared/contracts` yet.
 * Module-local on purpose; see docs/proposals/member-5/API_PROPOSAL.md.
 */
import { z } from 'zod';
import { MessageId } from '@/shared/contracts';

/** PATCH /messages/{id} (M-5). Same body bounds as `SendMessageRequest`. */
export const EditMessageRequest = z.object({ body: z.string().min(1).max(4000) }).strict();
export type EditMessageRequest = z.infer<typeof EditMessageRequest>;

/** POST /conversations/{id}/read (M-7). */
export const MarkReadRequest = z.object({ lastReadMessageId: MessageId }).strict();
export type MarkReadRequest = z.infer<typeof MarkReadRequest>;

/** GET /conversations/{id}/messages?before=&limit=30 (M-3). */
export const MessagesQuery = z
  .object({
    before: z.string().min(1).max(300).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();
export type MessagesQuery = z.infer<typeof MessagesQuery>;
