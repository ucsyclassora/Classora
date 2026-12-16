import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AttachmentId,
  type AttachmentTarget,
  type AttachmentView,
  type AuthContext,
  type FileId,
  type FileReferenceResolver,
  type Result,
} from '@/shared/contracts';
import { getAuditService } from '@/platform/audit/server';
import { getAuthorizationService } from '@/platform/authz/server';
import { getEventBus } from '@/platform/events/server';
import type { JobHandler } from '@/platform/jobs';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import { getFilesPort } from '@/modules/files-server';
import type { NotificationSources } from '@/modules/notifications';
import type { AssignmentReadPort } from '@/modules/schedule';
import { listLearningFileLinks } from './adapters/file-links';
import { createLearningServerOps, type LearningServerOps } from './adapters/ops-learning';
import {
  createAssignmentRepository,
  createGradeRepository,
  createLessonRepository,
  createStatsReader,
  createSubjectDirectory,
  createSubmissionRepository,
} from './adapters/supabase-learning-repository';
import { DEFAULT_LEARNING_POLICY } from './ports/deps';
import { registerLearningDeps, type LearningDepsFactory } from './runtime';

const factory: LearningDepsFactory = async ({ authz }) => {
  const db = await createServerSupabaseClient();
  const server = createLearningServerOps();
  return {
    lessons: createLessonRepository(db),
    assignments: createAssignmentRepository(db),
    submissions: createSubmissionRepository(db, server),
    grades: createGradeRepository(db, server),
    stats: createStatsReader(db),
    classroom: await getClassroomPort(),
    subjects: createSubjectDirectory(db),
    files: await getFilesPort(),
    authz,
    audit: getAuditService(),
    events: getEventBus(),
    policy: DEFAULT_LEARNING_POLICY,
    now: () => new Date(),
    newId: () => randomUUID(),
  };
};

declare global {
  var __classoraLearningRegistered: boolean | undefined;
}

/** Once per process. Runs when the module index is first imported by a page or route. */
if (globalThis.__classoraLearningRegistered !== true) {
  registerLearningDeps(factory);
  globalThis.__classoraLearningRegistered = true;
}

/** `NotificationSources['learning']` — ids only. */
export function getLearningNotificationSource(
  server: LearningServerOps = createLearningServerOps(),
): NotificationSources['learning'] {
  return {
    assignmentAudience: (assignment, subject) => server.assignmentAudience(assignment, subject),
  };
}

/** The schedule module's `AssignmentReadPort`: `null` whenever the user may not read the assignment. */
export function getAssignmentReadPort(
  server: LearningServerOps = createLearningServerOps(),
): AssignmentReadPort {
  return { describeForUser: (user, assignment) => server.describeAssignment(user, assignment) };
}

export const DUE_SOON_JOB = 'learning.assignment_due_soon';
const DueSoonPayload = z.object({ assignmentId: z.string().uuid(), dueAt: z.string().min(1) });

/** The database enqueues the job and re-checks state, preferences and submissions when it runs (migration 0018). */
export function getLearningJobHandlers(
  server?: LearningServerOps,
): Promise<Record<string, JobHandler>> {
  return Promise.resolve({
    [DUE_SOON_JOB]: async (job) => {
      const { assignmentId, dueAt } = DueSoonPayload.parse(job.payload);
      await (server ?? createLearningServerOps()).notifyDueSoon(assignmentId, dueAt);
    },
  });
}

/**
 * Reference resolvers for the files module (registered once by the composition root).
 * `assignment_resource` has NO storage yet (no table links a file to an assignment), so it grants nothing.
 */
export function getLearningFileResolvers(
  server: () => LearningServerOps = () => createLearningServerOps(),
): FileReferenceResolver[] {
  return [
    {
      referenceType: 'lesson_resource',
      canReadViaReference: (user, file) => server().canReadFile(user, 'lesson_resource', file),
    },
    { referenceType: 'assignment_resource', canReadViaReference: () => Promise.resolve(false) },
    {
      referenceType: 'submission_version',
      canReadViaReference: (user, file) => server().canReadFile(user, 'submission_version', file),
    },
  ];
}

/**
 * Read-only attachment list for learning targets (`GET /api/v1/attachments`). Rows come from the caller's own
 * user-scoped client (RLS decides), and each file is described by the files module, which decides again.
 * Adding or removing lesson files stays with `/api/v1/lessons/{id}/resources`.
 */
export async function listLearningAttachments(
  request: Request,
  target: AttachmentTarget,
): Promise<Result<AttachmentView[], AppError>> {
  const authz = await getAuthorizationService();
  const ctx: Result<AuthContext, AppError> = await authz.getContext(request);
  if (!ctx.ok) return err(ctx.error);
  if (target.targetType !== 'lesson' && target.targetType !== 'submission_version') return ok([]);
  const links = await listLearningFileLinks(
    await createServerSupabaseClient(),
    target.targetType,
    target.targetId,
  );
  const files = await getFilesPort();
  const out: AttachmentView[] = [];
  for (const link of links) {
    const file = await files.describe(ctx.value, link.fileId as FileId);
    if (!file.ok) continue;
    out.push({
      id: link.fileId as AttachmentId,
      fileId: file.value.id,
      targetType: target.targetType,
      targetId: target.targetId,
      academicYearId: link.academicYearId as AcademicYearId,
      attachedBy: file.value.ownerId,
      attachedAt: link.submittedAt ?? file.value.createdAt,
      displayName: file.value.displayName,
      mimeType: file.value.mimeType,
      sizeBytes: file.value.sizeBytes,
      downloadPath: `/api/v1/files/${file.value.id}/download`,
      canDetach: false,
    });
  }
  return ok(out);
}
