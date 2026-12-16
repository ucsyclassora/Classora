/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import Link from 'next/link';
import type { ClassoraApi } from '../../api-client';
import { BrandLogo } from '../BrandLogo';
import {
  BookIcon,
  CalendarIcon,
  ChatIcon,
  ClipboardIcon,
  CloudIcon,
  FolderIcon,
  NoteIcon,
  SchoolIcon,
} from '../icons';
import { visibleNav } from '../shell/nav';
import { useLocale } from '../LocaleProvider';
import { useViewer } from '../viewer';
import { Feed } from './Feed';

const TILES = {
  '/lessons': BookIcon,
  '/assignments': ClipboardIcon,
  '/chat': ChatIcon,
  '/files': FolderIcon,
  '/notes': NoteIcon,
  '/calendar': CalendarIcon,
  '/classroom': SchoolIcon,
  '/drive': CloudIcon,
} as const;

export function HomeDashboard(props: { api?: ClassoraApi }) {
  const { t } = useLocale();
  const viewer = useViewer();
  return (
    <div className="cl-home">
      <div className="cl-home__head">
        <BrandLogo variant="header" height={72} />
        <h1>{t('home.greeting', { name: viewer?.displayName ?? '' })}</h1>
      </div>
      <nav className="cl-quicklinks" aria-label={t('home.quickLinks')}>
        {visibleNav(viewer?.permissions ?? []).map(({ href, labelKey }) => {
          if (!(href in TILES)) return null;
          const Icon = TILES[href as keyof typeof TILES];
          return (
            <Link key={href} href={href} className="cl-card cl-quicklink">
              <Icon size={26} />
              <span>{t(labelKey)}</span>
            </Link>
          );
        })}
      </nav>
      <Feed {...(props.api === undefined ? {} : { api: props.api })} />
    </div>
  );
}
