import { z } from 'zod';
import { AcademicYearId, FileId, FolderId, SubjectId, UserId } from './ids';
import { Instant } from './primitives';
import { STORAGE_TARGETS, UPLOAD_SHARINGS } from './personal-drive';

export const FILE_VISIBILITIES = ['private', 'shared', 'class', 'admin_only'] as const;
export const FILE_PURPOSES = [
  'avatar',
  'library',
  'lesson_resource',
  'assignment_resource',
  'submission',
  'note_attachment',
  'message_attachment',
  'assignment_resource',
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];
export const UPLOAD_STATES = [
  'pending',
  'uploading',
  'verifying',
  'complete',
  'failed',
  'quarantined',
] as const;

/** What clients ever see. No Drive IDs, no Drive URLs, no upload URIs here. */
export const FileRecord = z.object({
  id: FileId,
  ownerId: UserId,
  folderId: FolderId.nullable(),
  academicYearId: AcademicYearId.nullable(),
  purpose: z.enum(FILE_PURPOSES),
  displayName: z.string(),
  visibility: z.enum(FILE_VISIBILITIES),
  uploadState: z.enum(UPLOAD_STATES),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  versionNo: z.number().int(),
  /** Informational only; never a Drive id (D-V2-003). */
  storageTarget: z.enum(STORAGE_TARGETS),
  createdAt: Instant,
  /** "/api/v1/files/{id}/download" */
  downloadPath: z.string(),
});
export type FileRecord = z.infer<typeof FileRecord>;

export const Folder = z.object({
  id: FolderId,
  parentId: FolderId.nullable(),
  name: z.string(),
  visibility: z.enum(FILE_VISIBILITIES),
});
export type Folder = z.infer<typeof Folder>;

export const InitUploadRequest = z
  .object({
    displayName: z.string().max(255),
    mimeType: z.string(),
    sizeBytes: z.number().int().positive(),
    purpose: z.enum(FILE_PURPOSES),
    folderId: FolderId.optional(),
    academicYearId: AcademicYearId.optional(),
    /** D-V2-003 R3: the client states WHO may see the file; the server derives the Drive (never client-chosen). */
    sharing: z.enum(UPLOAD_SHARINGS),
    /** Required when sharing = 'subject'; forbidden otherwise. */
    subjectId: SubjectId.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.sharing === 'subject' && v.subjectId === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectId'],
        message: 'subject_required',
      });
    }
    if (v.sharing !== 'subject' && v.subjectId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectId'],
        message: 'subject_not_allowed',
      });
    }
  });
export type InitUploadRequest = z.infer<typeof InitUploadRequest>;

export const InitUploadResponse = z.object({
  fileId: FileId,
  uploadId: z.string().uuid(),
  /** Short-lived capability; never logged. */
  resumableUploadUrl: z.string().url(),
  expiresAt: Instant,
});
export type InitUploadResponse = z.infer<typeof InitUploadResponse>;
