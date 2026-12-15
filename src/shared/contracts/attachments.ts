import { z } from 'zod';
import { AcademicYearId, AttachmentId, FileId, UserId } from './ids';
import { Instant } from './primitives';

export const ATTACHMENT_TARGET_TYPES = [
  'lesson',
  'assignment',
  'submission_version',
  'note',
  'message',
] as const;
export type AttachmentTargetType = (typeof ATTACHMENT_TARGET_TYPES)[number];

export const AttachmentTarget = z.object({
  targetType: z.enum(ATTACHMENT_TARGET_TYPES),
  targetId: z.string().uuid(),
});
export type AttachmentTarget = z.infer<typeof AttachmentTarget>;

/** POST /api/v1/attachments  (idempotent via Idempotency-Key) */
export const AttachRequest = AttachmentTarget.extend({ fileId: FileId }).strict();
export type AttachRequest = z.infer<typeof AttachRequest>;

export const MAX_ATTACHMENTS_PER_TARGET = 10;

export const AttachmentView = z.object({
  id: AttachmentId,
  fileId: FileId,
  targetType: z.enum(ATTACHMENT_TARGET_TYPES),
  targetId: z.string().uuid(),
  academicYearId: AcademicYearId.nullable(),
  attachedBy: UserId,
  attachedAt: Instant,
  displayName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  /** "/api/v1/files/{fileId}/download" — the one and only download gate */
  downloadPath: z.string(),
  /** viewer may remove this attachment */
  canDetach: z.boolean(),
});
export type AttachmentView = z.infer<typeof AttachmentView>;
