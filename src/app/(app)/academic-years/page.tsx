import { redirect } from 'next/navigation';
import { pageMetadata } from '@/shared/i18n/page-title';

export const generateMetadata = () => pageMetadata('nav.years');

/** Academic years live in the Classroom page; this address stays valid for old links. */
export default function Page(): never {
  redirect('/classroom?tab=years');
}
