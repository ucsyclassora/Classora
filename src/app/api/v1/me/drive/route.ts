import { personalDriveRoute } from '@/modules/drive-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = personalDriveRoute('status');
