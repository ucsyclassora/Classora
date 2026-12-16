import type { ClassoraApi } from '@/shared/api-client';
import type { FileRecord } from '@/shared/contracts';
import type { UploadGateway } from '../UploadBox';

export type AttachmentGateway = UploadGateway &
  Pick<ClassoraApi, 'attachments' | 'attach' | 'detach' | 'listFiles'>;

/** A file chosen before its target exists (a submission or a chat message not sent yet). */
export interface DraftAttachment {
  readonly fileId: string;
  readonly displayName: string;
}

export const draftOf = (file: FileRecord): DraftAttachment => ({
  fileId: file.id,
  displayName: file.displayName,
});

/** Private files are readable by their owner only, so they can never go onto a shared target (spec R8). */
export const isPrivateFile = (file: Pick<FileRecord, 'visibility' | 'storageTarget'>): boolean =>
  file.visibility === 'private' || file.storageTarget === 'personal_drive';
