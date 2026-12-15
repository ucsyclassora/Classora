import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import '@/shared/ui/globals.css';
import { LOCALE_COOKIE, THEME_COOKIE, resolveLocale, resolveTheme } from '@/shared/i18n';
import { BrandCache, LocaleProvider, SkipLink, ThemeProvider } from '@/shared/ui';

const description = 'One-classroom learning platform';
const appUrl = process.env.NEXT_PUBLIC_APP_URL;

export const metadata: Metadata = {
  ...(appUrl ? { metadataBase: new URL(appUrl) } : {}),
  title: { default: 'Classora', template: '%s · Classora' },
  description,
  applicationName: 'Classora',
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'Classora',
    description,
    siteName: 'Classora',
    images: ['/brand/og-image.png?v=2'],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f8fa' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1116' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const store = await cookies();
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const theme = resolveTheme(store.get(THEME_COOKIE)?.value);
  return (
    <html lang={locale} data-theme={theme}>
      <body>
        <LocaleProvider initialLocale={locale}>
          <SkipLink />
          <BrandCache />
          <ThemeProvider initialPreference={theme}>{children}</ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
