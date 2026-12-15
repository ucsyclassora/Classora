import { learningHandlers } from '@/modules/learning';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const POST = withApi(learningHandlers.addLessonResource);
export const DELETE = withApi(learningHandlers.removeLessonResource);
