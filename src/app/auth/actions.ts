'use server';
import { redirect } from 'next/navigation';
import {
  createIdentityController,
  getIdentityRuntime,
  type ActionResult,
} from '@/modules/identity';

/** Server Actions are thin: parse the form (controller), call the service, redirect on success. */
const controller = async () => createIdentityController(await getIdentityRuntime());
const finish = (r: ActionResult): ActionResult => {
  if (r.ok && r.redirectTo !== undefined) redirect(r.redirectTo);
  return r;
};

export async function loginAction(next: string | null, formData: FormData): Promise<ActionResult> {
  return finish(await (await controller()).login(formData, next));
}
export async function registerAction(formData: FormData): Promise<ActionResult> {
  return finish(await (await controller()).register(formData));
}
export async function resendConfirmationAction(formData: FormData): Promise<ActionResult> {
  return finish(await (await controller()).resendConfirmation(formData));
}
export async function forgotPasswordAction(formData: FormData): Promise<ActionResult> {
  return finish(await (await controller()).forgotPassword(formData));
}
export async function resetPasswordAction(formData: FormData): Promise<ActionResult> {
  const r = await (await controller()).resetPassword(formData);
  // After a reset the recovery session is ended so the user signs in with the new password.
  if (r.ok) await (await controller()).logout();
  return finish(r.ok ? { ok: true, redirectTo: '/auth/login?notice=reset' } : r);
}
