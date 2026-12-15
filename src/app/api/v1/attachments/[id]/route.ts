import { deleteAttachment } from '@/composition/attachments';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const DELETE = withApi(deleteAttachment);
