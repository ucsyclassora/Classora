import 'server-only';
import {
  AttachmentId,
  AttachmentTarget,
  AttachRequest,
  type NoteId,
  appError,
  err,
  ok,
  type AppError,
  type AttachmentView,
  type Result,
} from '@/shared/contracts';
import { parseJsonBody, parseQuery, type ApiContext, type ApiOk } from '@/platform/http';
import { listLearningAttachments } from '@/modules/learning';
import { resolveNoteAttachments } from '@/modules/notes';

/**
 * `/api/v1/attachments`, dispatched by target type (composition root: the only place that knows both modules).
 *   note                            list · attach · detach
 *   lesson, submission_version      list only
 *   assignment                      always empty (nothing can be attached to an assignment yet)
 *   message                         refused (chat attaches through its own message API)
 */
const notAllowed = (): Result<never, AppError> =>
  err(
    appError('ATTACHMENT_NOT_ALLOWED', 'validation.failed', {
      details: [{ path: 'targetType', issue: 'unsupported' }],
    }),
  );

export async function listAttachments({
  request,
}: ApiContext): Promise<Result<ApiOk<AttachmentView[]>, AppError>> {
  const q = parseQuery(request.url, AttachmentTarget);
  if (!q.ok) return q;
  const { targetType, targetId } = q.value;
  if (targetType === 'message') return notAllowed();
  if (targetType !== 'note') {
    const listed = await listLearningAttachments(request, q.value);
    return listed.ok ? ok({ data: listed.value }) : listed;
  }
  const rt = await resolveNoteAttachments(request);
  if (!rt.ok) return rt;
  const listed = await rt.value.attachments.list(rt.value.ctx, targetId as NoteId);
  return listed.ok ? ok({ data: listed.value }) : listed;
}

export async function createAttachment({
  request,
}: ApiContext): Promise<Result<ApiOk<never>, AppError>> {
  const body = await parseJsonBody(request, AttachRequest);
  if (!body.ok) return body;
  if (body.value.targetType !== 'note') return notAllowed();
  const rt = await resolveNoteAttachments(request);
  if (!rt.ok) return rt;
  // Attaching the same file twice is a no-op, so a retried request (same Idempotency-Key) is safe.
  const done = await rt.value.attachments.attach(
    rt.value.ctx,
    body.value.targetId as NoteId,
    body.value.fileId,
  );
  return done.ok ? ok({ noContent: true as const }) : done;
}

export async function deleteAttachment({
  request,
}: ApiContext): Promise<Result<ApiOk<never>, AppError>> {
  const id = AttachmentId.safeParse(new URL(request.url).pathname.split('/').filter(Boolean).pop());
  if (!id.success) return err(appError('NOT_FOUND', 'resource.not_found'));
  const rt = await resolveNoteAttachments(request);
  if (!rt.ok) return rt;
  const done = await rt.value.attachments.detach(rt.value.ctx, id.data);
  return done.ok ? ok({ noContent: true as const }) : done;
}
