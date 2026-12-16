import { pageMetadata } from '@/shared/i18n/page-title';
import { FilesScreen } from '@/modules/files';

export const generateMetadata = () => pageMetadata('nav.files');

export default function FilesRoute() {
  return <FilesScreen />;
}
