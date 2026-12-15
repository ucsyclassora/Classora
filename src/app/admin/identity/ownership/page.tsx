import { OwnershipPage } from '@/modules/identity';
import { transferOwnershipAction } from '../actions';

export const dynamic = 'force-dynamic';

export default function Page() {
  return <OwnershipPage transfer={transferOwnershipAction} />;
}
