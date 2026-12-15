# SHARED_CONTRACTS.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/SHARED_CONTRACTS.md` · Git: `docs/architecture/SHARED_CONTRACTS.md` · code home (after approval): `src/shared/contracts/*.ts`
> Version 0.1 · 2026-12-10 · TypeScript/Zod snippets are **design specifications, not compiled or tested code**. Pin the Zod version after checking the current release (D-031 scope note).

These definitions are the single vocabulary for all five members. Names here equal the DB names in `DATABASE_SCHEMA.md` (snake_case in DB ↔ camelCase in TS; mapping is mechanical and done only in repository code). A module may **extend** a contract only through a Member-1-approved change.

## 1. Primitives and conventions
```ts
import { z } from 'zod';

// Branded IDs: a UserId cannot be passed where a FileId is expected.
const id = <B extends string>(_b: B) => z.string().uuid().brand<B>();
export const UserId = id('UserId');             export type UserId = z.infer<typeof UserId>;
export const AcademicYearId = id('AcademicYearId'); export type AcademicYearId = z.infer<typeof AcademicYearId>;
export const SubjectId = id('SubjectId');       export type SubjectId = z.infer<typeof SubjectId>;
export const MembershipId = id('MembershipId'); export type MembershipId = z.infer<typeof MembershipId>;
export const LessonId = id('LessonId');         export type LessonId = z.infer<typeof LessonId>;
export const AssignmentId = id('AssignmentId'); export type AssignmentId = z.infer<typeof AssignmentId>;
export const SubmissionId = id('SubmissionId'); export type SubmissionId = z.infer<typeof SubmissionId>;
export const SubmissionVersionId = id('SubmissionVersionId'); export type SubmissionVersionId = z.infer<typeof SubmissionVersionId>;
export const GradeId = id('GradeId');           export type GradeId = z.infer<typeof GradeId>;
export const NoteId = id('NoteId');             export type NoteId = z.infer<typeof NoteId>;
export const FileId = id('FileId');             export type FileId = z.infer<typeof FileId>;
export const FolderId = id('FolderId');         export type FolderId = z.infer<typeof FolderId>;
export const ConversationId = id('ConversationId'); export type ConversationId = z.infer<typeof ConversationId>;
export const MessageId = id('MessageId');       export type MessageId = z.infer<typeof MessageId>;
export const EventId = id('EventId');           export type EventId = z.infer<typeof EventId>;
export const NotificationId = id('NotificationId'); export type NotificationId = z.infer<typeof NotificationId>;
export const ArchiveRunId = id('ArchiveRunId'); export type ArchiveRunId = z.infer<typeof ArchiveRunId>;

/** All instants are ISO-8601 UTC strings on the wire (e.g. "2026-12-10T08:46:00.000Z"). */
export const Instant = z.string().datetime({ offset: false });
export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Locale = z.enum(['en', 'my']);
export const ThemePreference = z.enum(['light', 'dark', 'system']);
```
Wire format: JSON, camelCase, no `null` for "absent optional" in requests (omit the key); responses use `null` only where the schema says nullable.

## 2. Roles, statuses, permissions (single definitions)
```ts
export const ROLES = ['owner', 'senior_admin', 'admin', 'member'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_RANK: Record<Role, number> = { owner: 4, senior_admin: 3, admin: 2, member: 1 };

export const ACCOUNT_STATUSES = ['pending', 'approved', 'rejected', 'suspended', 'disabled'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Mirrors permission_catalog.key; a CI test asserts equality with the DB rows. */
export const PERMISSION_KEYS = [
  'accounts.view','accounts.approve','accounts.reject','accounts.suspend','accounts.reactivate','accounts.disable',
  'roles.appoint_admin','roles.remove_admin','roles.appoint_senior_admin','roles.remove_senior_admin',
  'admins.manage_permissions','ownership.transfer','audit.view',
  'classroom.manage','years.manage','years.archive','memberships.manage','subjects.manage','enrollments.manage',
  'lessons.manage','assignments.manage','submissions.view_all','grades.manage','grades.release',
  'files.view_admin_only','files.manage_library','files.moderate','drive.manage_connection',
  'archive.view','archive.operate','archive.approve_deletion',
  'chat.moderate','events.manage','notifications.broadcast',
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

/** Server-resolved identity used by every service call. NEVER built from client input or JWT metadata. */
export interface AuthContext {
  readonly userId: UserId;
  readonly role: Role;
  readonly accountStatus: AccountStatus;
  readonly permissions: ReadonlySet<PermissionKey>; // effective: role defaults + active grants
  readonly requestId: string;
}
```

## 3. User identity and profile
```ts
export const ProfileSummary = z.object({         // safe to show to other approved members
  id: UserId, displayName: z.string().min(1).max(80), avatarUrl: z.string().nullable(), // opaque app URL, never a Drive URL
});
export const Profile = ProfileSummary.extend({   // own profile / admin view
  role: z.enum(ROLES), accountStatus: z.enum(ACCOUNT_STATUSES),
  preferredLocale: Locale, themePreference: ThemePreference,
  createdAt: Instant, approvedAt: Instant.nullable(),
});
export const UpdateOwnProfile = z.object({       // .strict(): role/accountStatus keys are rejected, not ignored
  displayName: z.string().min(1).max(80).optional(),
  preferredLocale: Locale.optional(), themePreference: ThemePreference.optional(),
}).strict();
export const RegisterRequest = z.object({
  email: z.string().email().max(254), password: z.string().min(10).max(128),
  displayName: z.string().min(1).max(80), captchaToken: z.string().optional(),
}).strict();                                     // no role/status/permission fields exist
export const SetAccountStatusRequest = z.object({
  to: z.enum(['approved','rejected','suspended','disabled']), reason: z.string().max(500).optional(),
}).strict();
export const ChangeRoleRequest = z.object({ to: z.enum(['senior_admin','admin','member']) }).strict(); // 'owner' impossible
export const SetAdminPermissionRequest = z.object({ permission: z.enum(PERMISSION_KEYS), granted: z.boolean() }).strict();
```
Email is not part of `Profile` (authoritative in Supabase Auth; exposed only to holders of `accounts.view` through a dedicated server function) — D-026.

## 4. Classroom, academic years, subjects, memberships
```ts
export const Classroom = z.object({ name: z.string(), description: z.string().nullable(),
  defaultTimezone: z.string(), defaultLocale: Locale });
export const ACADEMIC_YEAR_STATUSES = ['planned','active','archived'] as const;
export const AcademicYear = z.object({ id: AcademicYearId, label: z.string(), startsOn: DateOnly, endsOn: DateOnly,
  status: z.enum(ACADEMIC_YEAR_STATUSES), archivedAt: Instant.nullable() });
export const Subject = z.object({ id: SubjectId, academicYearId: AcademicYearId, name: z.string(),
  code: z.string().nullable(), isActive: z.boolean() });
export const YearMembership = z.object({ id: MembershipId, academicYearId: AcademicYearId, userId: UserId,
  joinedAt: Instant, endedAt: Instant.nullable() });
export const SubjectEnrollment = z.object({ subjectId: SubjectId, academicYearId: AcademicYearId,
  userId: UserId, membershipId: MembershipId, endedAt: Instant.nullable() });
```
**Cross-module service interface (provided by `classroom`, consumed by others):**
```ts
export interface ClassroomPort {
  getActiveYear(): Promise<AcademicYear | null>;
  getYear(id: AcademicYearId): Promise<AcademicYear | null>;
  isCurrentMember(user: UserId, year: AcademicYearId): Promise<boolean>;
  wasMember(user: UserId, year: AcademicYearId): Promise<boolean>;       // historical (archive)
  isYearWritable(year: AcademicYearId): Promise<boolean>;                // status === 'active'
  isEnrolled(user: UserId, subject: SubjectId): Promise<boolean>;
}
```

## 5. Authorization contract (owned by Member 1, `platform/authz`)
```ts
export type Action = `${string}.${string}`;                 // e.g. 'lessons.update'
export interface ResourceRef { type: string; id: string; academicYearId?: AcademicYearId; ownerId?: UserId; }
export interface AuthorizationService {
  getContext(request: Request): Promise<Result<AuthContext, AppError>>;   // 401 / ACCOUNT_* handled here
  requireApproved(ctx: AuthContext): Result<void, AppError>;
  requirePermission(ctx: AuthContext, key: PermissionKey): Result<void, AppError>;
  outranks(ctx: AuthContext, targetRole: Role): boolean;                  // strict rank rule INV-06
  assertYearWritable(year: AcademicYearId): Promise<Result<void, AppError>>; // ARCHIVE_READ_ONLY
}
```
Modules compose these with their own resource rules; they **do not** define roles, permission keys, or rank logic.

## 6. Learning and notes
```ts
export const Lesson = z.object({ id: LessonId, academicYearId: AcademicYearId, subjectId: SubjectId, title: z.string(),
  body: z.string().nullable(), status: z.enum(['draft','published']), publishedAt: Instant.nullable(), createdBy: UserId });
export const LessonResource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('file'), fileId: FileId, title: z.string(), position: z.number().int() }),
  z.object({ kind: z.literal('url'), url: z.string().url().startsWith('https://'), title: z.string(), position: z.number().int() }),
]);
export const Assignment = z.object({ id: AssignmentId, academicYearId: AcademicYearId, subjectId: SubjectId,
  lessonId: LessonId.nullable(), title: z.string(), instructions: z.string().nullable(), dueAt: Instant.nullable(),
  maxScore: z.number().positive(), status: z.enum(['draft','published','closed']),
  latePolicy: z.enum(['block','allow_flagged']) });
export const SubmissionVersion = z.object({ id: SubmissionVersionId, submissionId: SubmissionId, versionNo: z.number().int().min(1),
  body: z.string().nullable(), fileIds: z.array(FileId), submittedAt: Instant, isLate: z.boolean() }); // immutable
export const Submission = z.object({ id: SubmissionId, assignmentId: AssignmentId, studentId: UserId,
  latestVersionNo: z.number().int(), versions: z.array(SubmissionVersion).optional() });
export const Grade = z.object({ id: GradeId, submissionVersionId: SubmissionVersionId, score: z.number().min(0),
  maxScore: z.number().positive(), feedback: z.string().nullable(), released: z.boolean(), revisionNo: z.number().int(),
  gradedBy: UserId, gradedAt: Instant });
export const CreateSubmissionVersion = z.object({ body: z.string().max(50_000).optional(), fileIds: z.array(FileId).max(10).default([]) }).strict();
export const SetGrade = z.object({ score: z.number().min(0), feedback: z.string().max(5000).optional(), reason: z.string().max(500).optional() }).strict();
// Server rejects score > assignment.maxScore; maxScoreSnapshot is never client-supplied.
export const NOTE_VISIBILITIES = ['private','shared','class'] as const;
export const Note = z.object({ id: NoteId, ownerId: UserId, academicYearId: AcademicYearId, subjectId: SubjectId.nullable(),
  title: z.string(), body: z.string(), visibility: z.enum(NOTE_VISIBILITIES), sharedWith: z.array(UserId).optional() });
```

## 7. Files, folders, Google Drive references
```ts
export const FILE_VISIBILITIES = ['private','shared','class','admin_only'] as const;
export const FILE_PURPOSES = ['avatar','library','lesson_resource','submission','note_attachment','message_attachment'] as const;
export const UPLOAD_STATES = ['pending','uploading','verifying','complete','failed','quarantined'] as const;
/** What clients ever see. No Drive IDs, no Drive URLs, no upload URIs here. */
export const FileRecord = z.object({ id: FileId, ownerId: UserId, folderId: FolderId.nullable(), academicYearId: AcademicYearId.nullable(),
  purpose: z.enum(FILE_PURPOSES), displayName: z.string(), visibility: z.enum(FILE_VISIBILITIES),
  uploadState: z.enum(UPLOAD_STATES), mimeType: z.string(), sizeBytes: z.number().int().nonnegative(),
  versionNo: z.number().int(), createdAt: Instant, downloadPath: z.string() /* "/api/v1/files/{id}/download" */ });
export const Folder = z.object({ id: FolderId, parentId: FolderId.nullable(), name: z.string(), visibility: z.enum(FILE_VISIBILITIES) });
export const InitUploadRequest = z.object({ displayName: z.string().max(255), mimeType: z.string(), sizeBytes: z.number().int().positive(),
  purpose: z.enum(FILE_PURPOSES), folderId: FolderId.optional(), academicYearId: AcademicYearId.optional() }).strict();
export const InitUploadResponse = z.object({ fileId: FileId, uploadId: z.string().uuid(),
  resumableUploadUrl: z.string().url(), /* short-lived capability; never logged; see D-002/C-02 */ expiresAt: Instant });
/** Provided by `files`; consumed by learning/communication/notes for attachments. */
export interface FilesPort {
  assertAttachable(ctx: AuthContext, fileId: FileId, purpose: (typeof FILE_PURPOSES)[number]): Promise<Result<void, AppError>>;
  canRead(ctx: AuthContext, fileId: FileId): Promise<boolean>;
  describe(ctx: AuthContext, fileId: FileId): Promise<Result<FileRecord, AppError>>;
}
/** Registered by modules that reference files, so `files` never imports them (IR-9). */
export interface FileReferenceResolver {
  readonly referenceType: 'lesson_resource' | 'submission_version' | 'message_attachment';
  canReadViaReference(userId: UserId, fileId: FileId): Promise<boolean>;
}
```

## 8. Conversations, messages, attachments
```ts
export const CONVERSATION_TYPES = ['class','subject','private'] as const;
export const Conversation = z.object({ id: ConversationId, type: z.enum(CONVERSATION_TYPES), academicYearId: AcademicYearId,
  subjectId: SubjectId.nullable(), otherParticipant: ProfileSummary.nullable() /* private only */, unreadCount: z.number().int() });
export const Message = z.object({ id: MessageId, conversationId: ConversationId, sender: ProfileSummary, body: z.string().nullable(), // null when deleted
  attachments: z.array(z.object({ fileId: FileId, displayName: z.string(), mimeType: z.string(), sizeBytes: z.number().int() })),
  createdAt: Instant, editedAt: Instant.nullable(), deleted: z.boolean() });
export const SendMessageRequest = z.object({ clientMessageId: z.string().uuid(), body: z.string().min(1).max(4000),
  attachmentFileIds: z.array(FileId).max(5).default([]) }).strict();
export const MessagePage = z.object({ items: z.array(Message), nextBefore: z.string().nullable() }); // default limit 30
export const FindOrCreatePrivateConversation = z.object({ otherUserId: UserId }).strict();
/** Realtime payload (signal only — no body). */
export const RealtimeMessageSignal = z.object({ type: z.literal('message.created'), conversationId: ConversationId, messageId: MessageId, createdAt: Instant });
```

## 9. Events, reminders, notifications
```ts
export const CalendarEvent = z.object({ id: EventId, academicYearId: AcademicYearId, subjectId: SubjectId.nullable(), title: z.string(),
  description: z.string().nullable(), startsAt: Instant, endsAt: Instant, allDay: z.boolean(),
  visibility: z.enum(['class','subject','invited']), cancelledAt: Instant.nullable() });
export const CreateReminder = z.object({ eventId: EventId.optional(), assignmentId: AssignmentId.optional(), remindAt: Instant })
  .strict().refine(v => (v.eventId !== undefined) !== (v.assignmentId !== undefined), 'exactly one target');
export const NOTIFICATION_TYPES = ['account.approved','account.rejected','account.suspended','assignment.published','assignment.due_soon',
  'grade.released','event.created','event.reminder','message.new','announcement'] as const;
export const Notification = z.object({ id: NotificationId, type: z.enum(NOTIFICATION_TYPES), entityType: z.string().nullable(),
  entityId: z.string().uuid().nullable(), payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])), // ids/labels only
  createdAt: Instant, readAt: Instant.nullable() });
```
Privacy rule: `message.new` payload carries `{conversationId, conversationType}` only — **no sender text, no body**; display text is generated client-side from the type (D-024).

## 10. Domain events (in-process, `platform/events`) — avoids module cycles
```ts
export type DomainEvent =
  | { type: 'account.status_changed'; userId: UserId; from: AccountStatus; to: AccountStatus }
  | { type: 'assignment.published'; assignmentId: AssignmentId; academicYearId: AcademicYearId; subjectId: SubjectId; dueAt: string | null }
  | { type: 'grade.released'; submissionVersionId: SubmissionVersionId; studentId: UserId }
  | { type: 'event.created'; eventId: EventId; academicYearId: AcademicYearId }
  | { type: 'message.created'; conversationId: ConversationId; messageId: MessageId; senderId: UserId }
  | { type: 'year.archived'; academicYearId: AcademicYearId };
export interface EventBus { publish(e: DomainEvent): Promise<void>; subscribe<T extends DomainEvent['type']>(t: T, h: (e: Extract<DomainEvent, { type: T }>) => Promise<void>): void; }
```
Handlers must be **idempotent** (same event twice ⇒ no duplicate notification, via `notifications.dedupe_key`).

## 11. Audit event contract
```ts
export const AuditEventInput = z.object({
  action: z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/), targetType: z.string().optional(), targetId: z.string().optional(),
  academicYearId: AcademicYearId.optional(), outcome: z.enum(['success','denied','failed']).default('success'),
  reason: z.string().max(500).optional(), metadata: z.record(z.string(), z.unknown()).default({}),
});
export interface AuditService { record(ctx: AuthContext | 'system', e: z.infer<typeof AuditEventInput>): Promise<void>; } // redacts known-secret keys; size-capped
```
Modules call `AuditService.record` only for actions in the catalog (`AUDIT_AND_RETENTION_POLICY.md` §2); DB-level `ops` functions write their own audit rows.

## 12. API envelope, errors, pagination
```ts
export const ERROR_CODES = [
  'UNAUTHENTICATED','ACCOUNT_PENDING','ACCOUNT_REJECTED','ACCOUNT_SUSPENDED','ACCOUNT_DISABLED',
  'FORBIDDEN','OWNER_PROTECTED','NOT_FOUND','VALIDATION_FAILED','CONFLICT','IDEMPOTENCY_KEY_REUSED',
  'ARCHIVE_READ_ONLY','PRECONDITION_FAILED','REAUTH_REQUIRED','PAYLOAD_TOO_LARGE','UNSUPPORTED_MEDIA_TYPE',
  'UPLOAD_NOT_VERIFIED','RATE_LIMITED','UPSTREAM_ERROR','SERVICE_UNAVAILABLE','INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface AppError { code: ErrorCode; message: string /* safe, localizable key preferred */; details?: { path: string; issue: string }[]; retryAfterSeconds?: number; }
export type Result<T, E = AppError> = { ok: true; value: T } | { ok: false; error: E };
export type ApiSuccess<T> = { ok: true; data: T; meta?: { nextCursor?: string | null } };
export type ApiFailure = { ok: false; error: AppError & { requestId: string } };
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
export const PageQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().optional() });
```
HTTP mapping and per-endpoint rules: `API_CONTRACTS.md`.

## 13. Public module API surfaces (what each `index.ts` must export) [R]
| Module | Exports (types + ports) | Consumed by |
|---|---|---|
| `identity` (M2) | `Profile`, `ProfileSummary`, `getProfileSummaries(ids)`, `listAccounts`, account/role services (call `ops.*`) | all |
| `classroom` (M2) | `ClassroomPort`, `AcademicYear`, `Subject`, membership/enrollment services | learning, notes, files, communication, schedule, archive, administration |
| `files` (M4) | `FilesPort`, `FileRecord`, `FileReferenceResolver` registry | learning, notes, communication |
| `archive` (M4) | `ArchiveRun`, lifecycle service interface (`requestBackup`, `startVerification`, `startRestoreTest`, `getRetention`) | administration, classroom (archive trigger) |
| `learning` (M3) | `Lesson`, `Assignment`, `Submission`, `Grade`, publishes domain events | administration |
| `communication`/`schedule`/`notifications` (M5) | `Conversation`, `Message`, `CalendarEvent`, `Notification`; notifications subscribes to `EventBus` | — |
| `platform/authz`, `platform/audit`, `platform/events`, `platform/jobs` (M1) | as in §5, §10, §11 | all |
