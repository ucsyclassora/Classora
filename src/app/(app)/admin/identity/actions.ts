'use server';
import {
  createIdentityController,
  getIdentityRuntime,
  type ActionResult,
} from '@/modules/identity';

const controller = async () => createIdentityController(await getIdentityRuntime());

export async function setAccountStatusAction(
  userId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).setAccountStatus(userId, formData);
}
export async function changeRoleAction(userId: string, formData: FormData): Promise<ActionResult> {
  return (await controller()).changeRole(userId, formData);
}
export async function setAdminPermissionAction(
  adminId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).setAdminPermission(adminId, formData);
}
export async function transferOwnershipAction(formData: FormData): Promise<ActionResult> {
  return (await controller()).transferOwnership(formData);
}
