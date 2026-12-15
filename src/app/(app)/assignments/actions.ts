'use server';
import { revalidatePath } from 'next/cache';
import { AssignmentId, CreateSubmissionVersion } from '@/shared/contracts';
import {
  failedAction,
  resolveLearningForPage,
  toActionResult,
  type ActionResult,
} from '@/modules/learning';

/**
 * Student submission (catalog L-7). The Server Action only parses and delegates: the service decides membership,
 * deadline, late policy, version cap, idempotency and archive rules. `studentId` is never an argument.
 */
export async function submitAction(
  assignmentId: string,
  idempotencyKey: string,
  input: { body: string; fileIds: readonly string[] },
): Promise<ActionResult<{ versionNo: number; isLate: boolean; replayed: boolean }>> {
  const id = AssignmentId.safeParse(assignmentId);
  const body = CreateSubmissionVersion.safeParse({ body: input.body, fileIds: input.fileIds });
  if (!id.success || !body.success) return failedAction('VALIDATION_FAILED', 'validation.failed');
  const rt = await resolveLearningForPage();
  if (!rt.ok) return toActionResult(rt);
  const result = await rt.value.services.submissions.submit(
    rt.value.ctx,
    id.data,
    body.data,
    idempotencyKey,
  );
  if (result.ok) revalidatePath(`/assignments/${id.data}`);
  return toActionResult(result, (v) => ({
    versionNo: v.version.versionNo,
    isLate: v.version.isLate,
    replayed: v.replayed,
  }));
}
