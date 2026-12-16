import type { UserId } from './ids';

export const ROLES = ['owner', 'senior_admin', 'admin', 'member'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_RANK: Readonly<Record<Role, number>> = {
  owner: 4,
  senior_admin: 3,
  admin: 2,
  member: 1,
};

export const ACCOUNT_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'suspended',
  'disabled',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Mirrors `permission_catalog.key`; `permission-catalog.parity.test.ts` asserts equality with the SQL seed. */
export const PERMISSION_KEYS = [
  'accounts.view',
  'accounts.approve',
  'accounts.reject',
  'accounts.suspend',
  'accounts.reactivate',
  'accounts.disable',
  'roles.appoint_admin',
  'roles.remove_admin',
  'roles.appoint_senior_admin',
  'roles.remove_senior_admin',
  'admins.manage_permissions',
  'ownership.transfer',
  'audit.view',
  'classroom.manage',
  'years.manage',
  'years.archive',
  'memberships.manage',
  'subjects.manage',
  'enrollments.manage',
  'lessons.manage',
  'assignments.manage',
  'submissions.view_all',
  'grades.manage',
  'grades.release',
  'files.view_admin_only',
  'files.manage_library',
  'files.moderate',
  'drive.manage_connection',
  'archive.view',
  'archive.operate',
  'archive.approve_deletion',
  'chat.moderate',
  'events.manage',
  'notifications.broadcast',
  'announcements.manage',
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export interface PermissionCatalogEntry {
  readonly module: string;
  /** Only the Owner holds it; never delegable. */
  readonly ownerOnly: boolean;
  /** Held by every Senior Admin by default. */
  readonly seniorAdminDefault: boolean;
  /** May be granted to an Admin by an Owner / Senior Admin who holds it themself (D-007). */
  readonly delegableToAdmin: boolean;
  readonly description: string;
}

const e = (
  module: string,
  flags: 'O' | 'S' | 'SD',
  description: string,
): PermissionCatalogEntry => ({
  module,
  ownerOnly: flags === 'O',
  seniorAdminDefault: flags === 'S' || flags === 'SD',
  delegableToAdmin: flags === 'SD',
  description,
});

/** Single TypeScript definition of the catalog (PERMISSION_MATRIX.md §3). Total over PermissionKey. */
export const PERMISSION_CATALOG: Readonly<Record<PermissionKey, PermissionCatalogEntry>> = {
  'accounts.view': e('identity', 'SD', 'List and see account records (status, role; no secrets)'),
  'accounts.approve': e('identity', 'SD', 'Approve a pending account'),
  'accounts.reject': e('identity', 'SD', 'Reject a pending account'),
  'accounts.suspend': e('identity', 'SD', 'Suspend an approved account'),
  'accounts.reactivate': e('identity', 'SD', 'Reactivate a suspended account'),
  'accounts.disable': e('identity', 'S', 'Disable an account / re-enable a disabled account'),
  'roles.appoint_admin': e('identity', 'S', 'Appoint an Admin (member to admin)'),
  'roles.remove_admin': e('identity', 'S', 'Remove an Admin (admin to member)'),
  'roles.appoint_senior_admin': e('identity', 'O', 'Appoint a Senior Admin'),
  'roles.remove_senior_admin': e('identity', 'O', 'Remove a Senior Admin'),
  'admins.manage_permissions': e('identity', 'S', 'Grant or revoke delegable Admin permissions'),
  'ownership.transfer': e('identity', 'O', 'Transfer the Owner role'),
  'audit.view': e('platform', 'S', 'Read audit events'),
  'classroom.manage': e('classroom', 'S', 'Edit classroom name, description and defaults'),
  'years.manage': e('classroom', 'S', 'Create, edit and activate academic years'),
  'years.archive': e('classroom', 'O', 'Archive an academic year'),
  'memberships.manage': e('classroom', 'SD', 'Add or end year memberships'),
  'subjects.manage': e('classroom', 'SD', 'Create and edit subjects'),
  'enrollments.manage': e('classroom', 'SD', 'Manage subject enrollments'),
  'lessons.manage': e('learning', 'SD', 'Create, edit and publish lessons'),
  'assignments.manage': e('learning', 'SD', 'Create, publish and close assignments'),
  'submissions.view_all': e('learning', 'SD', 'View all submissions for grading'),
  'grades.manage': e('learning', 'SD', 'Grade and revise grades'),
  'grades.release': e('learning', 'SD', 'Release grades to students'),
  'files.view_admin_only': e('files', 'SD', 'Read admin-only files'),
  'files.manage_library': e('files', 'SD', 'Manage class-visible library files and folders'),
  'files.moderate': e('files', 'SD', 'Remove class-visible files uploaded by others'),
  'drive.manage_connection': e('files', 'O', 'Connect or disconnect Google Drive'),
  'archive.view': e('archive', 'S', 'See archive and backup status'),
  'archive.operate': e('archive', 'S', 'Run backup, verification, restore tests; request deletion'),
  'archive.approve_deletion': e('archive', 'O', 'Approve and execute permanent deletion'),
  'chat.moderate': e('communication', 'SD', 'Delete messages in class and subject chats only'),
  'events.manage': e('schedule', 'SD', 'Create, edit and cancel class events'),
  'notifications.broadcast': e('notifications', 'SD', 'Send class announcements'),
  'announcements.manage': e('feed', 'SD', 'Create, edit and delete Home-feed announcements'),
};

/** Server-resolved identity used by every service call. NEVER built from client input or JWT metadata. */
export interface AuthContext {
  readonly userId: UserId;
  readonly role: Role;
  readonly accountStatus: AccountStatus;
  /** Effective permissions: role defaults + active grants (resolved by the database). */
  readonly permissions: ReadonlySet<PermissionKey>;
  readonly requestId: string;
}

export const isRole = (v: unknown): v is Role => (ROLES as readonly unknown[]).includes(v);
export const isAccountStatus = (v: unknown): v is AccountStatus =>
  (ACCOUNT_STATUSES as readonly unknown[]).includes(v);
export const isPermissionKey = (v: unknown): v is PermissionKey =>
  (PERMISSION_KEYS as readonly unknown[]).includes(v);
