import { filesRoute } from '@/modules/files-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = filesRoute('listFolders');
export const POST = filesRoute('createFolder');
