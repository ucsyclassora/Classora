'use server';
import {
  createClassroomController,
  getClassroomRuntime,
  type ActionResult,
} from '@/modules/classroom';

const controller = async () => createClassroomController(await getClassroomRuntime());

export async function updateClassroomAction(formData: FormData): Promise<ActionResult> {
  return (await controller()).updateClassroom(formData);
}
export async function createSubjectAction(
  yearId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).createSubject(yearId, formData);
}
export async function updateSubjectAction(
  subjectId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).updateSubject(subjectId, formData);
}
export async function setEnrollmentsAction(
  subjectId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).setEnrollments(subjectId, formData);
}
export async function enrollAllAction(
  subjectId: string,
  formData: FormData,
): Promise<ActionResult> {
  return (await controller()).enrollAll(subjectId, formData);
}
