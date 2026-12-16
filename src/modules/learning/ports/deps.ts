import type {
  AcademicYearId,
  AuditService,
  ClassroomPort,
  EventBus,
  FilesPort,
  Subject,
  SubjectId,
  UserId,
  AuthorizationService,
} from '@/shared/contracts';
import type {
  AssignmentRepository,
  GradeRepository,
  LearningStatsReader,
  LessonRepository,
  SubmissionRepository,
} from './repositories';

/**
 * PROPOSED extension of `ClassroomPort` (Member 2). The shared port cannot answer "does this subject belong to this
 * year?" or "which subjects exist?", which server-side subject/year consistency requires. Until Member 1 extends
 * `ClassroomPort`, learning codes against this local interface (it duplicates no shared contract).
 */
export interface SubjectDirectoryPort {
  getSubject(id: SubjectId): Promise<Subject | null>;
  listSubjects(year: AcademicYearId): Promise<readonly Subject[]>;
}

/** PROPOSED (Member 2 directory contract): safe display fields only (D-026). Optional — UI falls back to a short id. */
export interface DirectoryPort {
  displayNames(ids: readonly UserId[]): Promise<ReadonlyMap<UserId, string>>;
}

export interface LearningPolicy {
  /** Cap on versions per submission (proposal default 10; Owner decision pending — U-03). */
  readonly maxSubmissionVersions: number;
}
export const DEFAULT_LEARNING_POLICY: LearningPolicy = { maxSubmissionVersions: 10 };

export interface LearningDeps {
  readonly lessons: LessonRepository;
  readonly assignments: AssignmentRepository;
  readonly submissions: SubmissionRepository;
  readonly grades: GradeRepository;
  readonly stats: LearningStatsReader;
  readonly classroom: ClassroomPort;
  readonly subjects: SubjectDirectoryPort;
  readonly files: FilesPort;
  /** Only `assertYearWritable` is used (ARCHIVE_READ_ONLY when the year is not active). */
  readonly authz: Pick<AuthorizationService, 'assertYearWritable'>;
  readonly audit: AuditService;
  readonly events: EventBus;
  readonly directory?: DirectoryPort;
  readonly policy: LearningPolicy;
  /** Server clock. Deadlines are decided from this, never from client input. */
  readonly now: () => Date;
  readonly newId: () => string;
}
