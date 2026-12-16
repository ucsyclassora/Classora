import { createIdentityHandlers, getIdentityRuntime } from '@/modules/identity';

export const dynamic = 'force-dynamic';

const h = createIdentityHandlers(getIdentityRuntime);

export const PUT = h.accounts.changeRole;
