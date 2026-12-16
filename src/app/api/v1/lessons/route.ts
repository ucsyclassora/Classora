import { learningHandlers } from '@/modules/learning';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(learningHandlers.listLessons);
export const POST = withApi(learningHandlers.createLesson);
