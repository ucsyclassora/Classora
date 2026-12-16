import { z } from 'zod';
import {
  AcademicYearId,
  ERROR_CODES,
  MembershipId,
  PERMISSION_KEYS,
  ROLES,
  ACCOUNT_STATUSES,
  SubjectId,
  UserId,
  appError,
  err,
  ok,
  type AppError,
  type AuthContext,
  type PermissionKey,
  type Result,
  type Role,
} from '@/shared/contracts';

/** Minimal structural view of `supabase.schema('ops')` — keeps this file testable without a live client. */
export interface OpsRpcClient {
  schema(name: 'ops'): {
    rpc(
      fn: string,
      args?: Record<string, unknown>,
    ): PromiseLike<{
      data: unknown;
      error: { message: string; code?: string | undefined } | null;
    }>;
  };
}

const OpsEnvelope = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.record(z.string(), z.unknown()) }),
  z.object({ ok: z.literal(false), code: z.enum(ERROR_CODES), message: z.string().max(300) }),
]);

/** Map a database/transport error to a SAFE AppError. The raw message (may contain SQL/identifiers) is never exposed. */
export function mapDbError(error: { message: string; code?: string | undefined }): AppError {
  if (error.message.startsWith('ARCHIVE_READ_ONLY'))
    return appError('ARCHIVE_READ_ONLY', 'year.read_only');
  const code = error.code ?? '';
  if (code === '42501') return appError('FORBIDDEN', 'auth.forbidden');
  if (code === 'P0002') return appError('NOT_FOUND', 'resource.not_found');
  if (code.startsWith('23')) return appError('CONFLICT', 'conflict');
  if (code.startsWith('22')) return appError('VALIDATION_FAILED', 'validation.failed');
  if (code.startsWith('PGRST') || code.startsWith('08') || code === '57P01') {
    return appError('SERVICE_UNAVAILABLE', 'service.unavailable');
  }
  return appError('INTERNAL', 'error.internal');
}

const Ids = {
  user: UserId,
  year: AcademicYearId,
  membership: MembershipId,
  subject: SubjectId,
};

const SetAccountStatusData = z.object({
  userId: Ids.user,
  from: z.enum(ACCOUNT_STATUSES),
  to: z.enum(ACCOUNT_STATUSES),
  sessionsRevoked: z.boolean(),
});
const ChangeRoleData = z.object({ userId: Ids.user, from: z.enum(ROLES), to: z.enum(ROLES) });
const SetAdminPermissionData = z.object({
  adminId: Ids.user,
  permission: z.enum(PERMISSION_KEYS),
  granted: z.boolean(),
  changed: z.boolean(),
});
const TransferOwnershipData = z.object({ previousOwnerId: Ids.user, newOwnerId: Ids.user });
const YearData = z.object({ academicYearId: Ids.year });
const AddMembershipData = z.object({ membershipId: Ids.membership });
const EndMembershipData = z.object({
  membershipId: Ids.membership,
  enrollmentsEnded: z.number().int(),
});
const EnrollAllData = z.object({ subjectId: Ids.subject, enrolled: z.number().int() });

export type SetAccountStatusResult = z.infer<typeof SetAccountStatusData>;
export type ChangeRoleResult = z.infer<typeof ChangeRoleData>;
export type SetAdminPermissionResult = z.infer<typeof SetAdminPermissionData>;
export type TransferOwnershipResult = z.infer<typeof TransferOwnershipData>;

export interface OpsClient {
  setAccountStatus(
    ctx: AuthContext,
    userId: UserId,
    to: 'approved' | 'rejected' | 'suspended' | 'disabled',
    reason?: string,
  ): Promise<Result<SetAccountStatusResult, AppError>>;
  changeRole(
    ctx: AuthContext,
    userId: UserId,
    to: Exclude<Role, 'owner'>,
  ): Promise<Result<ChangeRoleResult, AppError>>;
  setAdminPermission(
    ctx: AuthContext,
    adminId: UserId,
    key: PermissionKey,
    granted: boolean,
  ): Promise<Result<SetAdminPermissionResult, AppError>>;
  /** `reauthAt` = time of the actor's last real authentication (see platform/authz/reauth.ts). */
  transferOwnership(
    ctx: AuthContext,
    newOwner: UserId,
    reauthAt: Date,
  ): Promise<Result<TransferOwnershipResult, AppError>>;
  createYear(
    ctx: AuthContext,
    input: { label: string; startsOn: string; endsOn: string },
  ): Promise<Result<z.infer<typeof YearData>, AppError>>;
  updateYear(
    ctx: AuthContext,
    yearId: AcademicYearId,
    input: { label?: string; startsOn?: string; endsOn?: string },
  ): Promise<Result<z.infer<typeof YearData>, AppError>>;
  activateYear(
    ctx: AuthContext,
    yearId: AcademicYearId,
  ): Promise<Result<z.infer<typeof YearData>, AppError>>;
  addMembership(
    ctx: AuthContext,
    yearId: AcademicYearId,
    userId: UserId,
  ): Promise<Result<z.infer<typeof AddMembershipData>, AppError>>;
  endMembership(
    ctx: AuthContext,
    membershipId: MembershipId,
    reason?: string,
  ): Promise<Result<z.infer<typeof EndMembershipData>, AppError>>;
  enrollAllMembers(
    ctx: AuthContext,
    subjectId: SubjectId,
  ): Promise<Result<z.infer<typeof EnrollAllData>, AppError>>;
}

/** Raw application audit insert (ops.record_app_audit). Prefer `createAuditService`. */
export interface AuditRpc {
  recordAppAudit(args: {
    actorId: string | null;
    action: string;
    targetType: string | null;
    targetId: string | null;
    academicYearId: string | null;
    outcome: string;
    reason: string | null;
    metadata: Record<string, unknown>;
    requestId: string | null;
  }): Promise<Result<void, AppError>>;
}

export function createOpsClient(client: OpsRpcClient): OpsClient & AuditRpc {
  async function call<S extends z.ZodTypeAny>(
    fn: string,
    args: Record<string, unknown>,
    schema: S,
  ): Promise<Result<z.infer<S>, AppError>> {
    let response;
    try {
      response = await client.schema('ops').rpc(fn, args);
    } catch {
      return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
    }
    if (response.error !== null) return err(mapDbError(response.error));
    const envelope = OpsEnvelope.safeParse(response.data);
    if (!envelope.success) return err(appError('INTERNAL', 'error.internal'));
    if (!envelope.data.ok) return err(appError(envelope.data.code, envelope.data.message));
    const data = schema.safeParse(envelope.data.data);
    return data.success ? ok(data.data as z.infer<S>) : err(appError('INTERNAL', 'error.internal'));
  }

  return {
    setAccountStatus: (ctx, userId, to, reason) =>
      call(
        'set_account_status',
        {
          p_actor: ctx.userId,
          p_user: userId,
          p_to: to,
          p_reason: reason ?? null,
          p_request_id: ctx.requestId,
        },
        SetAccountStatusData,
      ),
    changeRole: (ctx, userId, to) =>
      call(
        'change_role',
        { p_actor: ctx.userId, p_user: userId, p_to: to, p_request_id: ctx.requestId },
        ChangeRoleData,
      ),
    setAdminPermission: (ctx, adminId, key, granted) =>
      call(
        'set_admin_permission',
        {
          p_actor: ctx.userId,
          p_admin: adminId,
          p_key: key,
          p_grant: granted,
          p_request_id: ctx.requestId,
        },
        SetAdminPermissionData,
      ),
    transferOwnership: (ctx, newOwner, reauthAt) =>
      call(
        'transfer_ownership',
        {
          p_actor: ctx.userId,
          p_new_owner: newOwner,
          p_reauth_at: reauthAt.toISOString(),
          p_request_id: ctx.requestId,
        },
        TransferOwnershipData,
      ),
    createYear: (ctx, input) =>
      call(
        'create_year',
        {
          p_actor: ctx.userId,
          p_label: input.label,
          p_starts_on: input.startsOn,
          p_ends_on: input.endsOn,
          p_request_id: ctx.requestId,
        },
        YearData,
      ),
    updateYear: (ctx, yearId, input) =>
      call(
        'update_year',
        {
          p_actor: ctx.userId,
          p_year: yearId,
          p_label: input.label ?? null,
          p_starts_on: input.startsOn ?? null,
          p_ends_on: input.endsOn ?? null,
          p_request_id: ctx.requestId,
        },
        YearData,
      ),
    activateYear: (ctx, yearId) =>
      call(
        'activate_year',
        { p_actor: ctx.userId, p_year: yearId, p_request_id: ctx.requestId },
        YearData,
      ),
    addMembership: (ctx, yearId, userId) =>
      call(
        'add_membership',
        { p_actor: ctx.userId, p_year: yearId, p_user: userId, p_request_id: ctx.requestId },
        AddMembershipData,
      ),
    endMembership: (ctx, membershipId, reason) =>
      call(
        'end_membership',
        {
          p_actor: ctx.userId,
          p_membership: membershipId,
          p_reason: reason ?? null,
          p_request_id: ctx.requestId,
        },
        EndMembershipData,
      ),
    enrollAllMembers: (ctx, subjectId) =>
      call(
        'enroll_all_members',
        { p_actor: ctx.userId, p_subject: subjectId, p_request_id: ctx.requestId },
        EnrollAllData,
      ),
    async recordAppAudit(a) {
      let response;
      try {
        response = await client.schema('ops').rpc('record_app_audit', {
          p_actor_id: a.actorId,
          p_action: a.action,
          p_target_type: a.targetType,
          p_target_id: a.targetId,
          p_academic_year_id: a.academicYearId,
          p_outcome: a.outcome,
          p_reason: a.reason,
          p_metadata: a.metadata,
          p_request_id: a.requestId,
        });
      } catch {
        return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
      }
      return response.error === null ? ok(undefined) : err(mapDbError(response.error));
    },
  };
}
