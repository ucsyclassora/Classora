import { archiveRoute } from '@/modules/archive-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = archiveRoute('listRuns');
