import { createIdentityHandlers, getIdentityRuntime } from '@/modules/identity';

export const dynamic = 'force-dynamic';

const h = createIdentityHandlers(getIdentityRuntime);

export const GET = h.admins.permissions.GET;
export const PUT = h.admins.permissions.PUT;
