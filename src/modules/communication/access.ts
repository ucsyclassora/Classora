/**
 * The single "may this user use this conversation" rule (RLS_POLICY_DESIGN `can_access_conversation`
 * plus D-028). There is deliberately NO role or permission input: Owner and admins get no read path.
 */
import type { ClassroomPort, ConversationId, UserId } from '@/shared/contracts';
import type { ChatRepository, ConversationDirectory, ConversationRecord } from './ports';

export interface ConversationAccess {
  conversation: ConversationRecord;
  yearActive: boolean;
  /** Archived year, left early: nothing created after this instant is visible (D-028). */
  readNotAfter: string | null;
  /** False in archived years, or when the other private participant is no longer eligible. */
  canSend: boolean;
}

const earliest = (a: string | null, b: string | null): string | null => {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) <= Date.parse(b) ? a : b;
};

export const otherParticipantOf = (c: ConversationRecord, me: UserId): UserId | null =>
  c.type !== 'private' ? null : c.userLow === me ? c.userHigh : c.userLow;

/** Returns null whenever the caller must not learn that the conversation exists. */
export async function resolveAccess(
  deps: { repo: ChatRepository; classroom: ClassroomPort; directory: ConversationDirectory },
  user: UserId,
  conversationId: ConversationId,
): Promise<ConversationAccess | null> {
  const { repo, classroom, directory } = deps;
  const conversation = await repo.getConversation(conversationId);
  if (conversation === null) return null;
  const { type, academicYearId, subjectId, userLow, userHigh } = conversation;
  if (type === 'private' && user !== userLow && user !== userHigh) return null;

  const year = await classroom.getYear(academicYearId);
  if (year === null || year.status === 'planned') return null;

  if (year.status === 'active') {
    if (!(await classroom.isCurrentMember(user, academicYearId))) return null;
    if (type === 'subject') {
      if (subjectId === null || !(await classroom.isEnrolled(user, subjectId))) return null;
    }
    let canSend = true;
    const other = otherParticipantOf(conversation, user);
    if (other !== null) {
      canSend =
        (await directory.isApproved(other)) &&
        (await classroom.isCurrentMember(other, academicYearId));
    }
    return { conversation, yearActive: true, readNotAfter: null, canSend };
  }

  if (!(await classroom.wasMember(user, academicYearId))) return null;
  const membership = await directory.getMembershipWindow(user, academicYearId);
  if (membership === null) return null;
  let readNotAfter = membership.endedAt;
  if (type === 'subject') {
    if (subjectId === null) return null;
    const enrollment = await directory.getEnrollmentWindow(user, subjectId);
    if (enrollment === null) return null;
    readNotAfter = earliest(readNotAfter, enrollment.endedAt);
  }
  return { conversation, yearActive: false, readNotAfter, canSend: false };
}
