import { learningHandlers } from '@/modules/learning';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(learningHandlers.getAssignment);
export const PATCH = withApi(learningHandlers.updateAssignment);
