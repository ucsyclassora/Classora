import type { ReactNode } from 'react';
import { AuthGate, LogoutForm } from '@/shared/ui';
import { logoutAction } from '../accounts/actions';

export const dynamic = 'force-dynamic';

/** Everything signed-in users see: the /me gate, the shell and the floating notepad. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AuthGate logoutForm={<LogoutForm logout={logoutAction} />}>{children}</AuthGate>;
}
