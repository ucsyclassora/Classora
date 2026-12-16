/** What other modules consume from chat, wired by the composition root (Member 1). */
import type {
  ClassroomPort,
  ConversationId,
  FileReferenceResolver,
  UserId,
} from '@/shared/contracts';
import { resolveAccess } from './access';
import type { ChatRepository, ConversationDirectory } from './ports';

/** Lets `files` authorize a download through a chat message without importing this module (IR-9). */
export function createMessageAttachmentResolver(deps: {
  repo: ChatRepository;
  classroom: ClassroomPort;
  directory: ConversationDirectory;
}): FileReferenceResolver {
  return {
    referenceType: 'message_attachment',
    async canReadViaReference(userId, fileId) {
      if (!(await deps.directory.isApproved(userId))) return false;
      for (const message of await deps.repo.findMessagesByAttachment(fileId)) {
        if (message.deletedAt !== null) continue;
        const access = await resolveAccess(deps, userId, message.conversationId);
        if (access === null) continue;
        const cutoff = access.readNotAfter;
        if (cutoff === null || Date.parse(message.createdAt) <= Date.parse(cutoff)) return true;
      }
      return false;
    },
  };
}

/** Minimal facts the notifications module needs: ids and type, never content. */
export function createConversationAudience(repo: ChatRepository) {
  return {
    async describe(
      id: ConversationId,
    ): Promise<{ type: 'class' | 'subject' | 'private'; participantIds: UserId[] } | null> {
      const c = await repo.getConversation(id);
      if (c === null) return null;
      const participantIds = [c.userLow, c.userHigh].filter((u): u is UserId => u !== null);
      return { type: c.type, participantIds };
    },
  };
}
