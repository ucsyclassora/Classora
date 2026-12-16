import { pageMetadata } from '@/shared/i18n/page-title';
import { ArchiveScreen } from '@/modules/archive';

export const generateMetadata = () => pageMetadata('nav.archive');

export default function ArchiveRoute() {
  return <ArchiveScreen />;
}
