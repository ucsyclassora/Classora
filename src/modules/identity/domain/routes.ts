import type { AccountStatus } from '@/shared/contracts';

/**
 * Route constants owned by Member 2. Member 1 wires navigation; these are the only places the paths live.
 * (Working names in MEMBER_2_UI_IMPLEMENTATION_PLAN.md were remapped onto the route folders this member owns.)
 */
export const ROUTES = {
  login: '/auth/login',
  register: '/auth/register',
  checkEmail: '/auth/check-email',
  forgotPassword: '/auth/forgot-password',
  resetPassword: '/auth/reset-password',
  callback: '/auth/callback',
  accountStatus: '/accounts/status',
  myAccount: '/accounts/me',
  adminAccounts: '/admin/identity/accounts',
  adminOwnership: '/admin/identity/ownership',
  home: '/',
  classroom: '/classroom',
  subjects: '/classroom/subjects',
  academicYears: '/academic-years',
} as const;

/** Where a signed-in user belongs. Disabled accounts never get a destination (they are signed out). */
export function landingPathFor(status: AccountStatus): string | null {
  switch (status) {
    case 'approved':
      return ROUTES.home;
    case 'pending':
    case 'rejected':
    case 'suspended':
      return ROUTES.accountStatus;
    case 'disabled':
      return null;
  }
}

/** Open-redirect guard for `?next=`: only same-origin absolute paths are honoured. */
export function safeNextPath(value: string | null | undefined, fallback: string): string {
  if (value === null || value === undefined) return fallback;
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    // eslint-disable-next-line no-control-regex -- redirect targets must not contain control characters
    /[\u0000-\u001f]/.test(value)
  ) {
    return fallback;
  }
  return value;
}
