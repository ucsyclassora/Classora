import { HomeDashboard } from '@/shared/ui';
import { pageMetadata } from '@/shared/i18n/page-title';

export const generateMetadata = () => pageMetadata('nav.home');

export default function HomePage() {
  return <HomeDashboard />;
}
