import { createAttachment, listAttachments } from '@/composition/attachments';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(listAttachments);
export const POST = withApi(createAttachment);
