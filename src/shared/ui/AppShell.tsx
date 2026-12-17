/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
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
            prefetch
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

const initialOf = (name: string): string => Array.from(name.trim())[0]?.toUpperCase() ?? '';

/**
 * Profile menu. The panel is rendered into <body> (position: fixed under the button): inside the top bar it
 * sits in an ancestor that already blurs its backdrop, and a nested backdrop-filter would not blur anything,
 * which made the panel look see-through.
 */
function UserMenu(props: { viewer: Viewer; logoutForm?: ReactNode }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const place = (): void => {
      const rect = button.current?.getBoundingClientRect();
      if (rect === undefined) return;
      setPos({ top: rect.bottom + 10, right: Math.max(12, window.innerWidth - rect.right) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent): void => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (panel.current?.contains(target) || button.current?.contains(target)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="cl-usermenu">
      <button
        ref={button}
        type="button"
        className="cl-iconbtn"
        aria-label={t('shell.userMenu')}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        <UserIcon />
      </button>
      {open
        ? createPortal(
            <div id={panelId} ref={panel} className="cl-usermenu__panel" style={pos}>
              <div className="cl-usermenu__who">
                <span className="cl-avatar" aria-hidden="true">
                  {initialOf(props.viewer.displayName)}
                </span>
                <div className="cl-usermenu__text">
                  <p className="cl-usermenu__name">{props.viewer.displayName}</p>
                  <p className="cl-muted">{t(`role.label.${props.viewer.role}`)}</p>
                </div>
              </div>
              <div className="cl-usermenu__row">
                <Link href="/accounts/me" className="cl-menulink" onClick={() => setOpen(false)}>
                  <UserIcon size={18} />
                  <span>{t('nav.account')}</span>
                </Link>
                {props.logoutForm}
              </div>
              <div className="cl-usermenu__prefs">
                <Preferences />
              </div>
            </div>,
            document.body,
          )
        : null}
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
  const currentEntry = entries.find((e) => e.href === current);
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
        {currentEntry === undefined ? null : (
          <h2 className="cl-topbar__title">{t(currentEntry.labelKey)}</h2>
        )}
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
        <Link href="/" className="cl-sidenav__brand">
          <BrandLogo variant="header" />
          <span>Classora</span>
        </Link>
        <GroupedNav entries={entries} current={current} />
        <Link href="/accounts/me" className="cl-sidenav__user">
          <span className="cl-avatar" aria-hidden="true">
            {initialOf(props.viewer.displayName)}
          </span>
          <span className="cl-usermenu__text">
            <strong>{props.viewer.displayName}</strong>
            <small>{t(`role.label.${props.viewer.role}`)}</small>
          </span>
        </Link>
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
