'use server';
import {
  createClassroomController,
  getClassroomRuntime,
  type ActionResult,
} from '@/modules/classroom';

const controller = async () => createClassroomController(await getClassroomRuntime());

export async function createYearAction(formData: FormData): Promise<ActionResult> {
  return (await controller()).createYear(formData);
}
export async function updateYearAction(yearId: string, formData: FormData): Promise<ActionResult> {
  return (await controller()).updateYear(yearId, formData);
}
export async function activateYearAction(
  yearId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).activateYear(yearId, formData);
}
export async function addMembershipAction(
  yearId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).addMembership(yearId, formData);
}
export async function endMembershipAction(
  membershipId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).endMembership(membershipId, formData);
}
