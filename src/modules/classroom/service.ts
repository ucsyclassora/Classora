import {
  AcademicYearId,
  MembershipId,
  SubjectId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AppError,
  type AuditService,
  type AuthContext,
  type Classroom,
  type ClassroomPort,
  type PermissionKey,
  type Result,
  type SubjectEnrollment,
  type UserId,
} from '@/shared/contracts';
import { requireApproved, requirePermission } from '@/platform/authz';
import { validationFailed } from '@/platform/http';
import type { OpsClient } from '@/platform/supabase';
import {
  canViewYearContent,
  checkMembershipsWritable,
  checkYearActivatable,
  checkYearEditable,
  checkYearWritable,
  planEnrollmentChange,
} from './domain/rules';
import {
  AddMembershipRequest,
  CreateSubjectRequest,
  CreateYearRequest,
  EndMembershipRequest,
  SetEnrollmentsRequest,
  UpdateClassroomRequest,
  UpdateSubjectRequest,
  UpdateYearRequest,
} from './domain/schemas';
import type { EnrollmentChange, MembershipView, SubjectView } from './domain/types';
import type { ClassroomRepository } from './ports';

export interface ClassroomServiceDeps {
  repo: ClassroomRepository;
  ops: Pick<
    OpsClient,
    | 'createYear'
    | 'updateYear'
    | 'activateYear'
    | 'addMembership'
    | 'endMembership'
    | 'enrollAllMembers'
  >;
  audit: AuditService;
}

const notFound = (): AppError => appError('NOT_FOUND', 'resource.not_found');

/**
 * Classroom services. `ctx` is always the SERVER-resolved AuthContext. Reads rely on RLS AND check visibility here;
 * year and membership writes go through `ops.*` (the migrations forbid direct writes); subject/classroom writes use
 * the user-scoped client (RLS requires the permission) and are audited by the app because no ops function exists yet.
 */
export function createClassroomService(deps: ClassroomServiceDeps) {
  const { repo, ops, audit } = deps;

  const gate = (ctx: AuthContext, key: PermissionKey): Result<void, AppError> =>
    requirePermission(ctx, key);

  async function loadYear(id: unknown): Promise<Result<AcademicYear, AppError>> {
    const parsed = AcademicYearId.safeParse(id);
    if (!parsed.success) return err(notFound());
    const year = await repo.getYear(parsed.data);
    if (!year.ok) return year;
    return year.value === null ? err(notFound()) : ok(year.value);
  }

  async function loadSubject(id: unknown): Promise<Result<SubjectView, AppError>> {
    const parsed = SubjectId.safeParse(id);
    if (!parsed.success) return err(notFound());
    const subject = await repo.getSubject(parsed.data);
    if (!subject.ok) return subject;
    return subject.value === null ? err(notFound()) : ok(subject.value);
  }

  /** Manager, or a member whose membership makes the year's content visible (archive-aware). */
  async function canSeeYearContent(
    ctx: AuthContext,
    year: AcademicYear,
    managePermission: PermissionKey,
  ): Promise<Result<boolean, AppError>> {
    if (ctx.permissions.has(managePermission)) return ok(true);
    const current = await repo.hasCurrentMembership(ctx.userId, year.id);
    if (!current.ok) return current;
    const historical = await repo.hasAnyMembership(ctx.userId, year.id);
    if (!historical.ok) return historical;
    return ok(canViewYearContent(year, { current: current.value, historical: historical.value }));
  }

  return {
    // ------------------------------------------------------------------ classroom (C-1)

    async getClassroom(ctx: AuthContext): Promise<Result<Classroom, AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      return repo.getClassroom();
    },

    async updateClassroom(ctx: AuthContext, input: unknown): Promise<Result<Classroom, AppError>> {
      const allowed = gate(ctx, 'classroom.manage');
      if (!allowed.ok) return allowed;
      const parsed = UpdateClassroomRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const updated = await repo.updateClassroom(parsed.data);
      if (!updated.ok) return updated;
      await audit.record(ctx, {
        action: 'classroom.settings.updated',
        targetType: 'classroom',
        targetId: '1',
        metadata: { changed: Object.keys(parsed.data).sort() },
      });
      return updated;
    },

    // ------------------------------------------------------------------ academic years (C-2, C-3, C-8)

    async listYears(ctx: AuthContext): Promise<Result<AcademicYear[], AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      return repo.listYears();
    },

    async getYear(ctx: AuthContext, id: unknown): Promise<Result<AcademicYear, AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      return loadYear(id);
    },

    async createYear(
      ctx: AuthContext,
      input: unknown,
    ): Promise<Result<{ academicYearId: AcademicYearId }, AppError>> {
      const allowed = gate(ctx, 'years.manage');
      if (!allowed.ok) return allowed;
      const parsed = CreateYearRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      return ops.createYear(ctx, parsed.data);
    },

    async updateYear(
      ctx: AuthContext,
      id: unknown,
      input: unknown,
    ): Promise<Result<{ academicYearId: AcademicYearId }, AppError>> {
      const allowed = gate(ctx, 'years.manage');
      if (!allowed.ok) return allowed;
      const parsed = UpdateYearRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const year = await loadYear(id);
      if (!year.ok) return year;
      const blocked = checkYearEditable(year.value);
      if (blocked !== null) return err(blocked);
      // The merged range must still be valid even when only one end is patched.
      const startsOn = parsed.data.startsOn ?? year.value.startsOn;
      const endsOn = parsed.data.endsOn ?? year.value.endsOn;
      if (endsOn <= startsOn) {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'endsOn', issue: 'ends_before_start' }],
          }),
        );
      }
      const changes = {
        ...(parsed.data.label === undefined ? {} : { label: parsed.data.label }),
        ...(parsed.data.startsOn === undefined ? {} : { startsOn: parsed.data.startsOn }),
        ...(parsed.data.endsOn === undefined ? {} : { endsOn: parsed.data.endsOn }),
      };
      return ops.updateYear(ctx, year.value.id, changes);
    },

    async activateYear(
      ctx: AuthContext,
      id: unknown,
    ): Promise<Result<{ academicYearId: AcademicYearId }, AppError>> {
      const allowed = gate(ctx, 'years.manage');
      if (!allowed.ok) return allowed;
      const year = await loadYear(id);
      if (!year.ok) return year;
      const active = await repo.getActiveYear();
      if (!active.ok) return active;
      const blocked = checkYearActivatable(year.value, active.value);
      if (blocked !== null) return err(blocked);
      return ops.activateYear(ctx, year.value.id);
    },

    /** C-8: years the caller was ever a member of (history is preserved; archived years stay readable). */
    async listMyYears(ctx: AuthContext): Promise<Result<AcademicYear[], AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      return repo.listYearsOfMember(ctx.userId);
    },

    // ------------------------------------------------------------------ memberships (C-5)

    async listMemberships(
      ctx: AuthContext,
      yearId: unknown,
    ): Promise<Result<MembershipView[], AppError>> {
      const allowed = gate(ctx, 'memberships.manage');
      if (!allowed.ok) return allowed;
      const year = await loadYear(yearId);
      if (!year.ok) return year;
      return repo.listMemberships(year.value.id);
    },

    async addMembership(
      ctx: AuthContext,
      yearId: unknown,
      input: unknown,
    ): Promise<Result<{ membershipId: MembershipId }, AppError>> {
      const allowed = gate(ctx, 'memberships.manage');
      if (!allowed.ok) return allowed;
      const parsed = AddMembershipRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const year = await loadYear(yearId);
      if (!year.ok) return year;
      const blocked = checkMembershipsWritable(year.value);
      if (blocked !== null) return err(blocked);
      // Approval is a precondition enforced by the database trigger (ops returns PRECONDITION_FAILED); approval
      // itself stays separate from membership (REQ: account approval != academic-year membership).
      return ops.addMembership(ctx, year.value.id, parsed.data.userId);
    },

    async endMembership(
      ctx: AuthContext,
      membershipId: unknown,
      input: unknown,
    ): Promise<Result<{ membershipId: MembershipId; enrollmentsEnded: number }, AppError>> {
      const allowed = gate(ctx, 'memberships.manage');
      if (!allowed.ok) return allowed;
      const parsed = EndMembershipRequest.safeParse(input ?? {});
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const id = MembershipId.safeParse(membershipId);
      if (!id.success) return err(notFound());
      const membership = await repo.getMembership(id.data);
      if (!membership.ok) return membership;
      if (membership.value === null) return err(notFound());
      if (membership.value.endedAt !== null)
        return err(appError('CONFLICT', 'classroom.error.membership_already_ended'));
      const year = await loadYear(membership.value.academicYearId);
      if (!year.ok) return year;
      const blocked = checkMembershipsWritable(year.value);
      if (blocked !== null) return err(blocked);
      return ops.endMembership(ctx, id.data, parsed.data.reason);
    },

    // ------------------------------------------------------------------ subjects (C-6)

    async listSubjects(
      ctx: AuthContext,
      yearId: unknown,
    ): Promise<Result<SubjectView[], AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const year = await loadYear(yearId);
      if (!year.ok) return year;
      const visible = await canSeeYearContent(ctx, year.value, 'subjects.manage');
      if (!visible.ok) return visible;
      if (!visible.value) return err(notFound());
      return repo.listSubjects(year.value.id);
    },

    async createSubject(
      ctx: AuthContext,
      yearId: unknown,
      input: unknown,
    ): Promise<Result<SubjectView, AppError>> {
      const allowed = gate(ctx, 'subjects.manage');
      if (!allowed.ok) return allowed;
      const parsed = CreateSubjectRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const year = await loadYear(yearId);
      if (!year.ok) return year;
      const blocked = checkYearWritable(year.value);
      if (blocked !== null) return err(blocked);
      const created = await repo.createSubject(year.value.id, parsed.data, ctx.userId);
      if (!created.ok) return created;
      await audit.record(ctx, {
        action: 'subject.created',
        targetType: 'subject',
        targetId: created.value.id,
        academicYearId: year.value.id,
        metadata: { name: created.value.name, code: created.value.code },
      });
      return created;
    },

    async updateSubject(
      ctx: AuthContext,
      subjectId: unknown,
      input: unknown,
    ): Promise<Result<SubjectView, AppError>> {
      const allowed = gate(ctx, 'subjects.manage');
      if (!allowed.ok) return allowed;
      const parsed = UpdateSubjectRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const subject = await loadSubject(subjectId);
      if (!subject.ok) return subject;
      const year = await loadYear(subject.value.academicYearId);
      if (!year.ok) return year;
      const blocked = checkYearWritable(year.value);
      if (blocked !== null) return err(blocked);
      const updated = await repo.updateSubject(subject.value.id, parsed.data);
      if (!updated.ok) return updated;
      await audit.record(ctx, {
        action: 'subject.updated',
        targetType: 'subject',
        targetId: subject.value.id,
        academicYearId: year.value.id,
        metadata: { changed: Object.keys(parsed.data).sort() },
      });
      return updated;
    },

    // ------------------------------------------------------------------ enrollments (C-7)

    async listEnrollments(
      ctx: AuthContext,
      subjectId: unknown,
    ): Promise<Result<SubjectEnrollment[], AppError>> {
      const allowed = gate(ctx, 'enrollments.manage');
      if (!allowed.ok) return allowed;
      const subject = await loadSubject(subjectId);
      if (!subject.ok) return subject;
      return repo.listActiveEnrollments(subject.value.id);
    },

    /** Replace the active enrollment set of a subject with `userIds`. Only CURRENT members of the same year qualify. */
    async setEnrollments(
      ctx: AuthContext,
      subjectId: unknown,
      input: unknown,
    ): Promise<Result<EnrollmentChange, AppError>> {
      const allowed = gate(ctx, 'enrollments.manage');
      if (!allowed.ok) return allowed;
      const parsed = SetEnrollmentsRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const subject = await loadSubject(subjectId);
      if (!subject.ok) return subject;
      const year = await loadYear(subject.value.academicYearId);
      if (!year.ok) return year;
      const blocked = checkYearWritable(year.value);
      if (blocked !== null) return err(blocked);

      const members = await repo.listMemberships(year.value.id);
      if (!members.ok) return members;
      const membershipByUser = new Map<UserId, MembershipId>(
        members.value.filter((m) => m.endedAt === null).map((m) => [m.userId, m.id]),
      );
      const strangers = parsed.data.userIds.filter((u) => !membershipByUser.has(u));
      if (strangers.length > 0) {
        return err(
          appError('PRECONDITION_FAILED', 'classroom.error.not_year_members', {
            details: strangers.map((_, i) => ({
              path: `userIds.${i}`,
              issue: 'not_a_current_member',
            })),
          }),
        );
      }

      const current = await repo.listActiveEnrollments(subject.value.id);
      if (!current.ok) return current;
      const plan = planEnrollmentChange(
        current.value.map((e) => e.userId),
        parsed.data.userIds,
      );

      for (const userId of plan.toEnroll) {
        const membershipId = membershipByUser.get(userId);
        if (membershipId === undefined) continue;
        const done = await repo.enroll({
          subject: subject.value,
          membershipId,
          userId,
          createdBy: ctx.userId,
        });
        if (!done.ok) return done;
      }
      for (const userId of plan.toEnd) {
        const done = await repo.endEnrollment(subject.value.id, userId);
        if (!done.ok) return done;
      }
      const change: EnrollmentChange = { added: plan.toEnroll.length, removed: plan.toEnd.length };
      if (change.added > 0 || change.removed > 0) {
        await audit.record(ctx, {
          action: 'enrollment.changed',
          targetType: 'subject',
          targetId: subject.value.id,
          academicYearId: year.value.id,
          metadata: { mode: 'set', added_count: change.added, removed_count: change.removed },
        });
      }
      return ok(change);
    },

    /** D-021 bulk action (database function audits it). */
    async enrollAllMembers(
      ctx: AuthContext,
      subjectId: unknown,
    ): Promise<Result<{ enrolled: number }, AppError>> {
      const allowed = gate(ctx, 'enrollments.manage');
      if (!allowed.ok) return allowed;
      const subject = await loadSubject(subjectId);
      if (!subject.ok) return subject;
      const done = await ops.enrollAllMembers(ctx, subject.value.id);
      return done.ok ? ok({ enrolled: done.value.enrolled }) : done;
    },
  };
}

export type ClassroomService = ReturnType<typeof createClassroomService>;

/**
 * `ClassroomPort` (shared contract, consumed by Members 3–5). Read-only facts over the repository.
 * Facts about OTHER users are only visible through RLS when the adapter runs as a privileged reader — see
 * CONTRACT_PROPOSAL.md ("ClassroomPort privileged reads"); until then they fail closed (false), never open.
 */
export function createClassroomPort(repo: ClassroomRepository): ClassroomPort {
  const bool = (r: Result<boolean, AppError>): boolean => r.ok && r.value;
  return {
    async getActiveYear() {
      const r = await repo.getActiveYear();
      return r.ok ? r.value : null;
    },
    async getYear(id) {
      const r = await repo.getYear(id);
      return r.ok ? r.value : null;
    },
    async isCurrentMember(user, year) {
      return bool(await repo.hasCurrentMembership(user, year));
    },
    async wasMember(user, year) {
      return bool(await repo.hasAnyMembership(user, year));
    },
    async isYearWritable(year) {
      const r = await repo.getYear(year);
      return r.ok && r.value !== null && r.value.status === 'active';
    },
    async isEnrolled(user, subject) {
      return bool(await repo.isEnrolled(user, subject));
    },
  };
}
