import { z } from 'zod';
import {
  AcademicYearId,
  FILE_PURPOSES,
  FILE_VISIBILITIES,
  FolderId,
  PageQuery,
  UserId,
} from '@/shared/contracts';
import { GRANT_ACCESS } from './types';

/** Module-local request schemas for catalog endpoints whose bodies the shared contracts do not define. All strict. */

export const LIST_SCOPES = ['mine', 'library', 'shared'] as const;

export const ListFilesQuery = PageQuery.extend({
  scope: z.enum(LIST_SCOPES).default('mine'),
  folderId: FolderId.optional(),
  academicYearId: AcademicYearId.optional(),
  purpose: z.enum(FILE_PURPOSES).optional(),
});
export type ListFilesQuery = z.infer<typeof ListFilesQuery>;

/** PATCH /files/{id}. At least one field. */
export const UpdateFileRequest = z
  .object({
    displayName: z.string().max(255).optional(),
    folderId: FolderId.nullable().optional(),
    visibility: z.enum(FILE_VISIBILITIES).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });
export type UpdateFileRequest = z.infer<typeof UpdateFileRequest>;

/** POST /files/{id}/versions (F-7): same checks as F-1; name/purpose/folder stay those of the file. */
export const InitVersionRequest = z
  .object({ mimeType: z.string(), sizeBytes: z.number().int().positive() })
  .strict();
export type InitVersionRequest = z.infer<typeof InitVersionRequest>;

const GrantInput = z
  .object({
    granteeUserId: UserId,
    access: z.enum(GRANT_ACCESS).default('read'),
    expiresAt: z.string().datetime({ offset: false }).nullable().optional(),
  })
  .strict();

/** PUT …/shares: the complete desired set of grants (replace semantics). */
export const SetSharesRequest = z.object({ grants: z.array(GrantInput).max(200) }).strict();
export type SetSharesRequest = z.infer<typeof SetSharesRequest>;

export const ListFoldersQuery = PageQuery.extend({
  parentId: FolderId.optional(),
  academicYearId: AcademicYearId.optional(),
});
export type ListFoldersQuery = z.infer<typeof ListFoldersQuery>;

export const CreateFolderRequest = z
  .object({
    name: z.string().max(255),
    parentId: FolderId.nullable().optional(),
    academicYearId: AcademicYearId.nullable().optional(),
    visibility: z.enum(FILE_VISIBILITIES).optional(),
    inheritPermissions: z.boolean().optional(),
  })
  .strict();
export type CreateFolderRequest = z.infer<typeof CreateFolderRequest>;

export const UpdateFolderRequest = z
  .object({
    name: z.string().max(255).optional(),
    parentId: FolderId.nullable().optional(),
    visibility: z.enum(FILE_VISIBILITIES).optional(),
    inheritPermissions: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });
export type UpdateFolderRequest = z.infer<typeof UpdateFolderRequest>;
