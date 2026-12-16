/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BrandLogo } from './BrandLogo';
import { Dialog } from './Dialog';
import {
  ArchiveIcon,
  BellIcon,
  BookIcon,
  CalendarIcon,
  ChatIcon,
  ClipboardIcon,
  CloudIcon,
  FolderIcon,
  HomeIcon,
  InfoIcon,
  MenuIcon,
  NoteIcon,
  SchoolIcon,
  ShieldIcon,
  UserIcon,
} from './icons';
import { useLocale } from './LocaleProvider';
import { Preferences } from './Preferences';
import {
  BOTTOM_NAV_HREFS,
  activeHref,
  visibleNav,
  type NavEntry,
  type NavIconName,
} from './shell/nav';
import type { Viewer } from './viewer';

const ICONS: Readonly<Record<NavIconName, (p: { size?: number }) => ReactNode>> = {
  home: HomeIcon,
  book: BookIcon,
  clipboard: ClipboardIcon,
  note: NoteIcon,
  folder: FolderIcon,
  chat: ChatIcon,
  calendar: CalendarIcon,
  bell: BellIcon,
  school: SchoolIcon,
  years: CalendarIcon,
  archive: ArchiveIcon,
  cloud: CloudIcon,
  user: UserIcon,
  shield: ShieldIcon,
  info: InfoIcon,
};

function NavLinks(props: {
  entries: readonly NavEntry[];
  current: string | null;
  onNavigate?: () => void;
}) {
  const { t } = useLocale();
  return (
    <>
      {props.entries.map((e) => {
        const Icon = ICONS[e.icon];
        return (
          <Link
            key={e.href}
            href={e.href}
            className="cl-navlink"
            aria-current={props.current === e.href ? 'page' : undefined}
            {...(props.onNavigate === undefined ? {} : { onClick: props.onNavigate })}
          >
            <Icon />
            <span>{t(e.labelKey)}</span>
          </Link>
        );
      })}
    </>
  );
}

function GroupedNav(props: {
  entries: readonly NavEntry[];
  current: string | null;
  onNavigate?: () => void;
}) {
  const { t } = useLocale();
  return (
    <>
      {(['main', 'manage'] as const).map((group) => {
        const inGroup = props.entries.filter((e) => e.group === group);
        if (inGroup.length === 0) return null;
        return (
          <div
            key={group}
            className="cl-navgroup"
            role="group"
            aria-label={t(`nav.group.${group}`)}
          >
            <p className="cl-navgroup__title" aria-hidden="true">
              {t(`nav.group.${group}`)}
            </p>
            <NavLinks {...props} entries={inGroup} />
          </div>
        );
      })}
    </>
  );
}

function UserMenu(props: { viewer: Viewer; logoutForm?: ReactNode }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent): void => {
      if (e.target instanceof Node && root.current !== null && !root.current.contains(e.target))
        setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return (
    <div
      className="cl-usermenu"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="cl-iconbtn"
        aria-label={t('shell.userMenu')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <UserIcon />
      </button>
      <div id={panelId} className="cl-usermenu__panel" hidden={!open}>
        <p className="cl-usermenu__name">{props.viewer.displayName}</p>
        <p className="cl-muted">{t(`role.label.${props.viewer.role}`)}</p>
        <div className="cl-usermenu__row">
          <Link href="/accounts/me" className="cl-menulink" onClick={() => setOpen(false)}>
            <UserIcon size={18} />
            <span>{t('nav.account')}</span>
          </Link>
          {props.logoutForm}
        </div>
        <Link href="/about" className="cl-menulink" onClick={() => setOpen(false)}>
          <InfoIcon size={18} />
          <span>{t('nav.about')}</span>
        </Link>
        <div className="cl-usermenu__prefs">
          <Preferences />
        </div>
      </div>
    </div>
  );
}

/**
 * Responsive shell: floating top bar, side navigation on desktop (>= 1024px), bottom navigation plus a drawer
 * below that. Which links appear depends on the viewer's permissions — convenience only, never security.
 */
export function AppShell(props: {
  viewer: Viewer;
  currentPath: string;
  unreadCount: number;
  logoutForm?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLocale();
  const [drawer, setDrawer] = useState(false);
  const entries = visibleNav(props.viewer.permissions);
  const current = activeHref(entries, props.currentPath);
  const bottom = entries.filter((e) => BOTTOM_NAV_HREFS.includes(e.href));
  const bellLabel =
    props.unreadCount > 0 ? t('shell.bellUnread', { count: props.unreadCount }) : t('shell.bell');

  return (
    <div className="cl-shell">
      <header className="cl-topbar">
        <Link href="/" className="cl-brandlink">
          <BrandLogo variant="header" />
          <span className="cl-brandlink__name" aria-hidden="true">
            Classora
          </span>
        </Link>
        <span className="cl-topbar__spacer" />
        <div className="cl-topbar__prefs">
          <Preferences />
        </div>
        <Link href="/notifications" className="cl-iconbtn cl-bell" aria-label={bellLabel}>
          <BellIcon />
          {props.unreadCount > 0 ? (
            <span className="cl-bell__badge" aria-hidden="true">
              {props.unreadCount > 99 ? '99+' : props.unreadCount}
            </span>
          ) : null}
        </Link>
        <UserMenu viewer={props.viewer} logoutForm={props.logoutForm} />
      </header>
      <nav className="cl-sidenav" aria-label={t('nav.primary')}>
        <GroupedNav entries={entries} current={current} />
      </nav>
      <main id="main-content" className="cl-main" tabIndex={-1}>
        {props.children}
      </main>
      <nav className="cl-bottomnav" aria-label={t('nav.primary')}>
        <NavLinks entries={bottom} current={current} />
        <button
          type="button"
          className="cl-navlink"
          aria-haspopup="dialog"
          onClick={() => setDrawer(true)}
        >
          <MenuIcon />
          <span>{t('nav.more')}</span>
        </button>
      </nav>
      {drawer ? (
        <Dialog
          variant="drawer"
          title={t('nav.menu')}
          closeLabel={t('shell.close')}
          onClose={() => setDrawer(false)}
        >
          <nav aria-label={t('nav.primary')}>
            <GroupedNav entries={entries} current={current} onNavigate={() => setDrawer(false)} />
            <NavLinks
              entries={[{ href: '/about', labelKey: 'nav.about', icon: 'info', group: 'main' }]}
              current={null}
              onNavigate={() => setDrawer(false)}
            />
          </nav>
        </Dialog>
      ) : null}
    </div>
  );
}

export { Preferences };
