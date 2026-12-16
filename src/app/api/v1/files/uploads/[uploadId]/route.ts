import { filesRoute } from '@/modules/files-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const DELETE = filesRoute('cancelUpload');
