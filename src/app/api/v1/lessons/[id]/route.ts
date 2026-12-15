import { learningHandlers } from '@/modules/learning';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(learningHandlers.getLesson);
export const PATCH = withApi(learningHandlers.updateLesson);
export const DELETE = withApi(learningHandlers.deleteLesson);
