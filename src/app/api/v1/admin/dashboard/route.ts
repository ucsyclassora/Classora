import { adminLearningHandlers } from '@/modules/administration';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(adminLearningHandlers.dashboard);
