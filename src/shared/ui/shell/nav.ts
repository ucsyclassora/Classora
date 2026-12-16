import type { MessageKey } from '../../i18n';

export type NavIconName =
  | 'home'
  | 'book'
  | 'clipboard'
  | 'note'
  | 'folder'
  | 'chat'
  | 'calendar'
  | 'bell'
  | 'school'
  | 'years'
  | 'archive'
  | 'cloud'
  | 'user'
  | 'shield'
  | 'info';

export interface NavEntry {
  href: string;
  labelKey: MessageKey;
  icon: NavIconName;
  group: 'main' | 'manage';
  /** Other path prefixes that belong to this entry (detail pages of tabs it hosts). */
  alsoActive?: readonly string[];
  /** Shown when the viewer holds at least one of these. Absent = every approved account. */
  anyOf?: readonly string[];
}

export const NAV_ENTRIES: readonly NavEntry[] = [
  { href: '/', labelKey: 'nav.home', icon: 'home', group: 'main' },
  { href: '/lessons', labelKey: 'nav.lessons', icon: 'book', group: 'main' },
  { href: '/assignments', labelKey: 'nav.assignments', icon: 'clipboard', group: 'main' },
  { href: '/chat', labelKey: 'nav.chat', icon: 'chat', group: 'main' },
  { href: '/notes', labelKey: 'nav.notes', icon: 'note', group: 'main' },
  { href: '/files', labelKey: 'nav.files', icon: 'folder', group: 'main' },
  { href: '/calendar', labelKey: 'nav.calendar', icon: 'calendar', group: 'main' },
  { href: '/notifications', labelKey: 'nav.notifications', icon: 'bell', group: 'main' },
  {
    href: '/classroom',
    labelKey: 'nav.classroom',
    icon: 'school',
    group: 'main',
    alsoActive: ['/academic-years'],
  },
  { href: '/drive', labelKey: 'nav.drive', icon: 'cloud', group: 'main' },
  { href: '/accounts/me', labelKey: 'nav.account', icon: 'user', group: 'main' },
  {
    href: '/archive',
    labelKey: 'nav.archive',
    icon: 'archive',
    group: 'manage',
    anyOf: ['archive.view', 'archive.operate', 'archive.approve_deletion'],
  },
  {
    href: '/admin/identity/accounts',
    labelKey: 'nav.adminAccounts',
    icon: 'shield',
    group: 'manage',
    anyOf: ['accounts.view'],
  },
  {
    href: '/admin/identity/ownership',
    labelKey: 'nav.adminOwnership',
    icon: 'shield',
    group: 'manage',
    anyOf: ['ownership.transfer'],
  },
  {
    href: '/admin/learning',
    labelKey: 'nav.adminLearning',
    icon: 'clipboard',
    group: 'manage',
    anyOf: ['lessons.manage', 'assignments.manage', 'submissions.view_all', 'grades.manage'],
  },
];

/** The four destinations on the mobile bottom bar; everything else is one tap away under "More". */
export const BOTTOM_NAV_HREFS: readonly string[] = ['/', '/lessons', '/assignments', '/chat'];

export function visibleNav(permissions: readonly string[]): NavEntry[] {
  return NAV_ENTRIES.filter(
    (e) => e.anyOf === undefined || e.anyOf.some((p) => permissions.includes(p)),
  );
}

/** The single entry to mark `aria-current`: the longest href that contains the current path. */
export function activeHref(
  entries: readonly { href: string; alsoActive?: readonly string[] }[],
  path: string,
): string | null {
  const within = (base: string): boolean =>
    base === '/' ? path === '/' : path === base || path.startsWith(`${base}/`);
  let best: string | null = null;
  for (const { href, alsoActive } of entries) {
    const hit = within(href) || (alsoActive ?? []).some(within);
    if (hit && (best === null || href.length > best.length)) best = href;
  }
  return best;
}
