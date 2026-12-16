/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import Link from 'next/link';
import type { ClassoraApi } from '../../api-client';
import { BrandLogo } from '../BrandLogo';
import { BookIcon, ChatIcon, ClipboardIcon, FolderIcon } from '../icons';
import { useLocale } from '../LocaleProvider';
import { useViewer } from '../viewer';
import { Feed } from './Feed';

const QUICK_LINKS = [
  { href: '/lessons', key: 'nav.lessons', Icon: BookIcon },
  { href: '/assignments', key: 'nav.assignments', Icon: ClipboardIcon },
  { href: '/chat', key: 'nav.chat', Icon: ChatIcon },
  { href: '/files', key: 'nav.files', Icon: FolderIcon },
] as const;

export function HomeDashboard(props: { api?: ClassoraApi }) {
  const { t } = useLocale();
  const viewer = useViewer();
  return (
    <div className="cl-stack">
      <div className="cl-home__head">
        <BrandLogo variant="header" height={72} />
        <h1>{t('home.greeting', { name: viewer?.displayName ?? '' })}</h1>
      </div>
      <nav className="cl-quicklinks" aria-label={t('home.quickLinks')}>
        {QUICK_LINKS.map(({ href, key, Icon }) => (
          <Link key={href} href={href} className="cl-card cl-quicklink">
            <Icon size={26} />
            <span>{t(key)}</span>
          </Link>
        ))}
      </nav>
      <Feed {...(props.api === undefined ? {} : { api: props.api })} />
    </div>
  );
}
