import { AboutView } from '@/shared/ui';
import { pageMetadata } from '@/shared/i18n/page-title';

export const generateMetadata = () => pageMetadata('about.title');

export default function AboutPage() {
  return <AboutView />;
}
