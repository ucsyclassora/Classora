import { z } from 'zod';
import { AcademicYearId, ok } from '@/shared/contracts';
import { parseQuery, type ApiContext } from '@/platform/http';
import { resolveAdminLearning } from '../runtime';

/** Transport adapter for catalog endpoint A-1 `GET /admin/dashboard?yearId=` (learning cards only). */
const DashboardQuery = z.object({ yearId: AcademicYearId });

export const adminLearningHandlers = {
  dashboard: async ({ request }: ApiContext) => {
    const rt = await resolveAdminLearning(request);
    if (!rt.ok) return rt;
    const q = parseQuery(request.url, DashboardQuery);
    if (!q.ok) return q;
    const r = await rt.value.service.dashboard(rt.value.ctx, q.value.yearId);
    return r.ok ? ok({ data: r.value }) : r;
  },
} as const;
