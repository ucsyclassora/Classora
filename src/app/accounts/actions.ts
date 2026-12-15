'use server';
import { redirect } from 'next/navigation';
import {
  createIdentityController,
  getIdentityRuntime,
  type ActionResult,
} from '@/modules/identity';

const controller = async () => createIdentityController(await getIdentityRuntime());

export async function updateProfileAction(formData: FormData): Promise<ActionResult> {
  return (await controller()).updateProfile(formData);
}
export async function logoutAction(_formData: FormData): Promise<ActionResult> {
  const r = await (await controller()).logout();
  if (r.ok && r.redirectTo !== undefined) redirect(r.redirectTo);
  return r;
}
export async function logoutAllAction(_formData: FormData): Promise<ActionResult> {
  const r = await (await controller()).logoutAll();
  if (r.ok && r.redirectTo !== undefined) redirect(r.redirectTo);
  return r;
}
