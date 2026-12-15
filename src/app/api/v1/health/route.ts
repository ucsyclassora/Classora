import { ok } from '@/shared/contracts';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

/** X-1 — liveness only: no version, no internals. Public. */
export const GET = withApi(() => Promise.resolve(ok({ data: { status: 'ok' } })));
