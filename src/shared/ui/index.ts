// Shared UI shell primitives (client-safe). Modules build against these; they must not fork them.
export { AppShell } from './AppShell';
export { Preferences } from './AppShell';
export { BrandCache } from './BrandCache';
export { BrandLogo } from './BrandLogo';
export { BRAND_VERSION, brandUrl } from './brand';
export { LocaleProvider, useLocale } from './LocaleProvider';
export { ThemeProvider, useTheme } from './ThemeProvider';
export { EmptyState, ErrorState, LoadingState, PermissionDenied, SuccessToast } from './states';
export type { BrandLogoVariant } from './BrandLogo';
export { ConfirmDialog, Dialog } from './Dialog';
export { useViewer, ViewerProvider, type Viewer } from './viewer';
export { AuthGate, Splash } from './shell/AuthGate';
export { ClearNotepadOnSubmit, LogoutForm } from './shell/LogoutForm';
export { downloadHref } from './download';
export { HomeDashboard } from './feed/HomeDashboard';
export { AboutLink, NotFoundView, PageError, SkipLink } from './pages';
export { AboutView } from './AboutView';
