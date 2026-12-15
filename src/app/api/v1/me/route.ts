import { createIdentityHandlers, getIdentityRuntime } from '@/modules/identity';

export const dynamic = 'force-dynamic';

const h = createIdentityHandlers(getIdentityRuntime);

export const GET = h.me.GET;
export const PATCH = h.me.PATCH;
