import type {
  AcademicYearId,
  AppError,
  AttachmentId,
  AuditService,
  AuthorizationService,
  ClassroomPort,
  FileId,
  Instant,
  Note,
  NoteId,
  PageQuery,
  Result,
  Subject,
  SubjectId,
  UserId,
} from '@/shared/contracts';

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

/** Persistence record: the shared `Note` (with the FULL recipient list) plus bookkeeping. Never returned to clients as-is. */
export interface NoteRecord {
  readonly note: Note & { readonly sharedWith: readonly UserId[] };
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  readonly deletedAt: Instant | null;
}

export type NoteScope =
  | { readonly kind: 'mine'; readonly ownerId: UserId }
  | { readonly kind: 'shared'; readonly recipientId: UserId }
  | { readonly kind: 'class' };

/**
 * Owner-keyed persistence. There is deliberately NO method that lists or reads notes by anything other than owner,
 * named recipient or class scope: administrators have no read path to private content (D-016).
 * No Supabase adapter exists yet (tables are not in migrations 001–008); the adapter must rely on RLS keyed to
 * owner / share rows and must never be called with a service-role client.
 */
export interface NoteRepository {
  insert(record: NoteRecord): Promise<void>;
  findById(id: NoteId): Promise<NoteRecord | null>;
  update(record: NoteRecord): Promise<void>;
  list(
    filter: { academicYearId: AcademicYearId; scope: NoteScope; subjectId?: SubjectId },
    page: PageQuery,
  ): Promise<Result<Page<NoteRecord>, AppError>>;
}

export interface NoteSubjectLookup {
  getSubject(id: SubjectId): Promise<Subject | null>;
}

/** PROPOSED (Member 2): safe member picker data for sharing (display name only, current members of a year). */
export interface MemberDirectoryPort {
  listMembers(
    year: AcademicYearId,
  ): Promise<readonly { readonly id: UserId; readonly label: string }[]>;
}

export interface NoteDeps {
  readonly directory?: MemberDirectoryPort;
  readonly notes: NoteRepository;
  readonly classroom: ClassroomPort;
  readonly subjects: NoteSubjectLookup;
  readonly authz: Pick<AuthorizationService, 'assertYearWritable'>;
  readonly audit: AuditService;
  readonly now: () => Date;
  readonly newId: () => string;
}

/** A link between a note and a file (table `note_attachments`). The file itself is owned by the `files` module. */
export interface NoteAttachmentRecord {
  readonly id: AttachmentId;
  readonly noteId: NoteId;
  readonly academicYearId: AcademicYearId;
  readonly fileId: FileId;
  readonly attachedBy: UserId;
  readonly attachedAt: Instant;
}

export interface NoteAttachmentStore {
  listActive(noteId: NoteId): Promise<NoteAttachmentRecord[]>;
  findActive(id: AttachmentId): Promise<NoteAttachmentRecord | null>;
  insert(input: {
    noteId: NoteId;
    academicYearId: AcademicYearId;
    fileId: FileId;
  }): Promise<'ok' | 'duplicate' | 'rejected'>;
  remove(id: AttachmentId): Promise<boolean>;
}
