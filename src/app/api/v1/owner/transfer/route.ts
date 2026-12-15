import { createIdentityHandlers, getIdentityRuntime } from '@/modules/identity';

export const dynamic = 'force-dynamic';

const h = createIdentityHandlers(getIdentityRuntime);

export const POST = h.ownership.transfer;
