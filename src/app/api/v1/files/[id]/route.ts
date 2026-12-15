import { filesRoute } from '@/modules/files-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = filesRoute('getFile');
export const PATCH = filesRoute('patchFile');
export const DELETE = filesRoute('deleteFile');
