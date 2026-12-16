import type { MessageKey } from '../i18n';

/** Static, public application details shown on /about. No secrets and nothing user-specific belongs here. */
export const APP_INFO = {
  name: 'Classora',
  organisation: 'UCSY',
  taglineKey: 'about.tagline' as MessageKey,
  descriptionKey: 'about.description' as MessageKey,
  /** `NEXT_PUBLIC_APP_VERSION` wins; the fallback mirrors package.json "version" (see B_TO_A_REQUESTS). */
  version: process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0-rc.1',
  build: process.env.NEXT_PUBLIC_APP_BUILD ?? null,
  year: 2026,
  stack: ['Next.js', 'React', 'TypeScript', 'Supabase', 'Google Drive API'],
  featureKeys: [
    'about.feature.feed',
    'about.feature.learning',
    'about.feature.notepad',
    'about.feature.drive',
    'about.feature.chat',
    'about.feature.i18n',
  ] as MessageKey[],
  developer: {
    telegramUrl: 'https://t.me/aung_myat_minn',
    email: 'aungmyatminnx@gmail.com',
  },
} as const;
