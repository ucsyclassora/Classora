import {
  appError,
  err,
  ok,
  type AppError,
  type FilePurpose,
  type PermissionKey,
  type Result,
} from '@/shared/contracts';
import type { Visibility } from '../shared-types';

/**
 * Upload policy. Numeric values are PROPOSALS (D-013 is Owner-pending): production-ready file handling must
 * not be claimed until the Owner sets them and the limits are tested. Everything is overridable by injection.
 */
export interface UploadPolicy {
  readonly maxFileBytes: number;
  readonly perUserQuotaBytes: number;
  readonly sessionTtlSeconds: number;
  readonly maxOpenUploadsPerUser: number;
  readonly maxFolderDepth: number;
  readonly maxGrantsPerTarget: number;
  /** Serve PDFs inline (needs the S7 viewer test); default false = always download. */
  readonly inlinePdf: boolean;
  /** D-034 (optional): audit reads of admin-only files by someone other than the owner. */
  readonly auditAdminOnlyReads: boolean;
}

export const DEFAULT_UPLOAD_POLICY: UploadPolicy = {
  maxFileBytes: 100 * 1024 * 1024,
  perUserQuotaBytes: 2 * 1024 * 1024 * 1024,
  sessionTtlSeconds: 24 * 3600,
  maxOpenUploadsPerUser: 3,
  maxFolderDepth: 10,
  maxGrantsPerTarget: 50,
  inlinePdf: false,
  auditAdminOnlyReads: true,
};

export type SniffKind = 'pdf' | 'png' | 'jpeg' | 'gif' | 'webp' | 'zip' | 'text';

interface AllowedType {
  readonly extensions: readonly string[];
  /** What the content must actually look like. */
  readonly kind: SniffKind;
  /** May the browser render it inline (images only; never HTML/SVG). */
  readonly inline: boolean;
}

/** Allow-list (D-013 proposal): documents, images, ZIP. No executables, scripts, HTML, SVG, XML, disk images. */
export const ALLOWED_TYPES: Readonly<Record<string, AllowedType>> = {
  'application/pdf': { extensions: ['pdf'], kind: 'pdf', inline: false },
  'text/plain': { extensions: ['txt', 'md', 'csv'], kind: 'text', inline: false },
  'image/png': { extensions: ['png'], kind: 'png', inline: true },
  'image/jpeg': { extensions: ['jpg', 'jpeg'], kind: 'jpeg', inline: true },
  'image/gif': { extensions: ['gif'], kind: 'gif', inline: true },
  'image/webp': { extensions: ['webp'], kind: 'webp', inline: true },
  'application/zip': { extensions: ['zip'], kind: 'zip', inline: false },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    extensions: ['docx'],
    kind: 'zip',
    inline: false,
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    extensions: ['xlsx'],
    kind: 'zip',
    inline: false,
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    extensions: ['pptx'],
    kind: 'zip',
    inline: false,
  },
  'application/vnd.oasis.opendocument.text': { extensions: ['odt'], kind: 'zip', inline: false },
  'application/vnd.oasis.opendocument.spreadsheet': {
    extensions: ['ods'],
    kind: 'zip',
    inline: false,
  },
  'application/vnd.oasis.opendocument.presentation': {
    extensions: ['odp'],
    kind: 'zip',
    inline: false,
  },
};

export const ALLOWED_MIME_TYPES: readonly string[] = Object.keys(ALLOWED_TYPES);
const OCTET = 'application/octet-stream';

/** Images that may be shown inline; PDFs only when the policy opts in. Everything else is an attachment. */
export function isInlineAllowed(mimeType: string, policy: UploadPolicy): boolean {
  if (mimeType === 'application/pdf') return policy.inlinePdf;
  return ALLOWED_TYPES[mimeType]?.inline === true;
}

/** Content-Type to serve: only allow-listed types are echoed; anything else is opaque. */
export const safeContentType = (mimeType: string): string =>
  mimeType in ALLOWED_TYPES ? mimeType : OCTET;

// ---- display names ----

const MAX_NAME_CHARS = 255;
// Control chars, bidi overrides/isolates and line/paragraph separators. ZWSP/ZWNJ/ZWJ are deliberately
// allowed: they occur in legitimate Burmese text.
/* eslint-disable no-control-regex */
const FORBIDDEN_NAME_CHARS =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/u;
/* eslint-enable no-control-regex */

const bad = (path: string, issue: string): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path, issue }] });

/** NFC-normalize, trim, and reject path separators, control and bidi-override characters. */
export function normalizeDisplayName(raw: string, path = 'displayName'): Result<string, AppError> {
  const name = raw.normalize('NFC').trim();
  if (name.length === 0) return err(bad(path, 'too_small'));
  if ([...name].length > MAX_NAME_CHARS) return err(bad(path, 'too_big'));
  if (FORBIDDEN_NAME_CHARS.test(name)) return err(bad(path, 'invalid_characters'));
  if (/[\\/]/.test(name)) return err(bad(path, 'path_separator'));
  if (/^\.+$/.test(name)) return err(bad(path, 'reserved_name'));
  return ok(name);
}

export const extensionOf = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i <= 0 || i === name.length - 1 ? '' : name.slice(i + 1).toLowerCase();
};

/** Declared type must be allow-listed AND consistent with the extension (final truth is the byte sniff). */
export function checkDeclaredType(displayName: string, mimeType: string): Result<void, AppError> {
  const allowed = ALLOWED_TYPES[mimeType.toLowerCase()];
  if (allowed === undefined)
    return err(appError('UNSUPPORTED_MEDIA_TYPE', 'files.type_not_allowed'));
  if (!allowed.extensions.includes(extensionOf(displayName))) {
    return err(appError('UNSUPPORTED_MEDIA_TYPE', 'files.type_not_allowed'));
  }
  return ok(undefined);
}

export function checkDeclaredSize(sizeBytes: number, policy: UploadPolicy): Result<void, AppError> {
  return sizeBytes > policy.maxFileBytes
    ? err(appError('PAYLOAD_TOO_LARGE', 'files.too_large'))
    : ok(undefined);
}

// ---- purpose rules ----

export interface PurposeRule {
  /** Visibilities the owner may choose for this purpose. */
  readonly visibilities: readonly Visibility[];
  readonly defaultVisibility: Visibility;
  /** Year-independent (e.g. avatar). */
  readonly yearIndependent: boolean;
  /** Managed content: uploading needs ANY of these permissions (empty = every approved member may upload). */
  readonly uploadPermissions: readonly PermissionKey[];
  /** New versions allowed (D-018: library/lesson resources; submissions never file-versioned). */
  readonly versionable: boolean;
}

/**
 * ASSUMPTIONS (flagged for Member 1 / Owner, see docs/proposals/member-4/OPEN_ITEMS.md):
 *  - submissions and message attachments stay `private` and are reached only via FileReferenceResolver;
 *  - avatars default to `class` (visible to approved users); directory policy D-026 is still open;
 *  - `library`, `lesson_resource` and `assignment_resource` are manager-owned content (`files.manage_library`);
 *    `assignment_resource` is the v2 purpose for teacher materials attached to assignments (D-V2-004).
 */
export const PURPOSE_RULES: Readonly<Record<FilePurpose, PurposeRule>> = {
  avatar: {
    visibilities: ['class', 'private'],
    defaultVisibility: 'class',
    yearIndependent: true,
    uploadPermissions: [],
    versionable: false,
  },
  library: {
    visibilities: ['class', 'shared', 'private', 'admin_only'],
    defaultVisibility: 'class',
    yearIndependent: false,
    uploadPermissions: ['files.manage_library'],
    versionable: true,
  },
  lesson_resource: {
    visibilities: ['class', 'shared', 'private'],
    defaultVisibility: 'private',
    yearIndependent: false,
    uploadPermissions: ['lessons.manage', 'files.manage_library'],
    versionable: true,
  },
  assignment_resource: {
    visibilities: ['class', 'shared', 'private'],
    defaultVisibility: 'private',
    yearIndependent: false,
    uploadPermissions: ['assignments.manage', 'files.manage_library'],
    versionable: true,
  },
  submission: {
    visibilities: ['private'],
    defaultVisibility: 'private',
    yearIndependent: false,
    uploadPermissions: [],
    versionable: false,
  },
  note_attachment: {
    visibilities: ['private', 'shared'],
    defaultVisibility: 'private',
    yearIndependent: false,
    uploadPermissions: [],
    versionable: false,
  },
  message_attachment: {
    visibilities: ['private'],
    defaultVisibility: 'private',
    yearIndependent: false,
    uploadPermissions: [],
    versionable: false,
  },
};

export const IDEMPOTENT_SCOPES = {
  initUpload: 'files.uploads.init',
  newVersion: 'files.versions.init',
} as const;
