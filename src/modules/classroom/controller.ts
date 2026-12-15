import type { AppError, AuthContext, Result } from '@/shared/contracts';
import { failure, toActionResult, type ActionResult } from './action-result';
import type { ClassroomRuntime } from './runtime-types';

const text = (form: FormData, name: string): string | undefined => {
  const v = form.get(name);
  return typeof v === 'string' ? v : undefined;
};
/** Blank optional text becomes `null` (clears the column) — only for fields the form actually posted. */
const nullable = (form: FormData, name: string): string | null | undefined => {
  const v = text(form, name);
  if (v === undefined) return undefined;
  return v.trim() === '' ? null : v;
};
const defined = <T extends Record<string, unknown>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Form -> service adapters: fields are PICKED by name, ids come from trusted arguments, authority from the session. */
export function createClassroomController(rt: ClassroomRuntime) {
  const run = async <T>(
    fn: (ctx: AuthContext) => Promise<Result<T, AppError>>,
  ): Promise<Result<T, AppError>> => {
    const ctx = await rt.authContext();
    return ctx.ok ? fn(ctx.value) : ctx;
  };
  const done = async <T>(
    fn: (ctx: AuthContext) => Promise<Result<T, AppError>>,
    ok: Parameters<typeof toActionResult>[1],
  ): Promise<ActionResult> => {
    const r = await run(fn);
    return r.ok ? toActionResult(r, ok) : failure(r.error);
  };

  return {
    updateClassroom: (form: FormData) =>
      done(
        (ctx) =>
          rt.service.updateClassroom(
            ctx,
            defined({
              name: text(form, 'name'),
              description: nullable(form, 'description'),
              defaultTimezone: text(form, 'defaultTimezone'),
              defaultLocale: text(form, 'defaultLocale'),
            }),
          ),
        { message: 'cr.saved' },
      ),

    createYear: (form: FormData) =>
      done(
        (ctx) =>
          rt.service.createYear(ctx, {
            label: text(form, 'label'),
            startsOn: text(form, 'startsOn'),
            endsOn: text(form, 'endsOn'),
          }),
        { message: 'cr.years.created' },
      ),

    updateYear: (yearId: string, form: FormData) =>
      done(
        (ctx) =>
          rt.service.updateYear(
            ctx,
            yearId,
            defined({
              label: text(form, 'label'),
              startsOn: text(form, 'startsOn'),
              endsOn: text(form, 'endsOn'),
            }),
          ),
        { message: 'cr.saved' },
      ),

    activateYear: (yearId: string, _form: FormData) =>
      done((ctx) => rt.service.activateYear(ctx, yearId), { message: 'cr.years.activated' }),

    addMembership: (yearId: string, form: FormData) =>
      done((ctx) => rt.service.addMembership(ctx, yearId, { userId: text(form, 'userId') }), {
        message: 'cr.members.added',
      }),

    endMembership: (membershipId: string, form: FormData) => {
      const reason = text(form, 'reason')?.trim();
      return done((ctx) => rt.service.endMembership(ctx, membershipId, reason ? { reason } : {}), {
        message: 'cr.members.ended',
      });
    },

    createSubject: (yearId: string, form: FormData) =>
      done(
        (ctx) =>
          rt.service.createSubject(
            ctx,
            yearId,
            defined({
              name: text(form, 'name'),
              code: nullable(form, 'code'),
              description: nullable(form, 'description'),
            }),
          ),
        { message: 'cr.subjects.created' },
      ),

    updateSubject: (subjectId: string, form: FormData) =>
      done(
        (ctx) =>
          rt.service.updateSubject(
            ctx,
            subjectId,
            defined({
              name: text(form, 'name'),
              code: nullable(form, 'code'),
              description: nullable(form, 'description'),
              // An unchecked checkbox is simply absent from FormData; a hidden marker tells us the form carried it.
              ...(form.get('isActiveSubmitted') === '1'
                ? { isActive: form.get('isActive') === 'on' }
                : {}),
            }),
          ),
        { message: 'cr.saved' },
      ),

    setEnrollments: (subjectId: string, form: FormData) =>
      done(
        (ctx) =>
          rt.service.setEnrollments(ctx, subjectId, {
            userIds: form.getAll('userIds').filter((v): v is string => typeof v === 'string'),
          }),
        { message: 'cr.enrollments.saved' },
      ),

    enrollAll: (subjectId: string, _form: FormData) =>
      done((ctx) => rt.service.enrollAllMembers(ctx, subjectId), {
        message: 'cr.enrollments.saved',
      }),
  };
}

export type ClassroomController = ReturnType<typeof createClassroomController>;
