import { pageMetadata } from '@/shared/i18n/page-title';
import { OwnershipPage } from '@/modules/identity';
import { transferOwnershipAction } from '../actions';

export const generateMetadata = () => pageMetadata('nav.adminOwnership');

export const dynamic = 'force-dynamic';

export default function Page() {
  return <OwnershipPage transfer={transferOwnershipAction} />;
}
