import {
  appError,
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AuthContext,
  type ClassroomPort,
  type Result,
} from '@/shared/contracts';
import type { GranteeDirectory, ShareStore } from '../ports';
import type { SetSharesRequest } from '../schemas';
import type { ShareTarget, StoredGrant } from '../types';
import { toGrantView, type GrantView } from './view';

export interface GrantDeps {
  readonly classroom: ClassroomPort;
  readonly directory: GranteeDirectory;
  readonly shares: ShareStore;
  readonly now: () => Date;
  readonly newId: () => string;
  readonly maxGrants: number;
}

const bad = (path: string, issue: string): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path, issue }] });

/**
 * Validate and replace the complete grant set of a file or folder (PUT semantics). Grantees must be approved
 * accounts and, for year-bound content, current members of that year. Self-shares, duplicates and past expiry
 * are rejected. Existing grants not in `req` are revoked (never hard-deleted: they stay for audit).
 */
export async function replaceGrants(
  deps: GrantDeps,
  ctx: AuthContext,
  target: ShareTarget,
  yearId: AcademicYearId | null,
  req: SetSharesRequest,
): Promise<Result<{ grants: GrantView[]; added: number; revoked: number }, AppError>> {
  if (req.grants.length > deps.maxGrants) return err(bad('grants', 'too_many'));
  const nowDate = deps.now();
  const seen = new Set<string>();
  const next: StoredGrant[] = [];
  for (const [i, g] of req.grants.entries()) {
    const path = `grants.${String(i)}`;
    if (g.granteeUserId === ctx.userId) return err(bad(`${path}.granteeUserId`, 'self_share'));
    if (seen.has(g.granteeUserId)) return err(bad(`${path}.granteeUserId`, 'duplicate'));
    seen.add(g.granteeUserId);
    if (g.expiresAt != null && new Date(g.expiresAt).getTime() <= nowDate.getTime())
      return err(bad(`${path}.expiresAt`, 'in_the_past'));
    if ((await deps.directory.getAccountStatus(g.granteeUserId)) !== 'approved')
      return err(bad(`${path}.granteeUserId`, 'not_eligible'));
    if (yearId !== null && !(await deps.classroom.isCurrentMember(g.granteeUserId, yearId))) {
      return err(bad(`${path}.granteeUserId`, 'not_eligible'));
    }
    next.push({
      id: deps.newId(),
      target,
      granteeUserId: g.granteeUserId,
      access: g.access,
      grantedBy: ctx.userId,
      grantedAt: nowDate.toISOString(),
      expiresAt: g.expiresAt ?? null,
      revokedAt: null,
    });
  }
  const outcome = await deps.shares.replaceGrants(target, next, nowDate.toISOString());
  const grants = (await deps.shares.listActiveGrants(target, nowDate.toISOString())).map(
    toGrantView,
  );
  return ok({ ...outcome, grants });
}
