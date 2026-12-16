/**
 * Module-owned persistence and directory interfaces. No Supabase adapter exists because none of the
 * communication tables are in migrations 001-008. Record field names follow the Account-1
 * DATABASE_SCHEMA design (user_low/user_high, last_read_message_id, ...).
 */
import type {
  AcademicYearId,
  ConversationId,
  FileId,
  MessageId,
  ProfileSummary,
  Subject,
  SubjectId,
  UserId,
} from '@/shared/contracts';

export interface ConversationRecord {
  id: ConversationId;
  type: 'class' | 'subject' | 'private';
  academicYearId: AcademicYearId;
  subjectId: SubjectId | null;
  userLow: UserId | null;
  userHigh: UserId | null;
  createdAt: string;
}

export interface MessageRecord {
  id: MessageId;
  conversationId: ConversationId;
  senderId: UserId;
  clientMessageId: string;
  /** Hash of the ORIGINAL send payload, so a retry still matches after an edit. Needs a column. */
  payloadFingerprint: string;
  body: string;
  attachmentFileIds: FileId[];
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  deletedBy: UserId | null;
}

export interface ReadStateRecord {
  conversationId: ConversationId;
  userId: UserId;
  lastReadMessageId: MessageId;
  lastReadMessageAt: string;
  lastReadAt: string;
}

export interface ChatRepository {
  getConversation(id: ConversationId): Promise<ConversationRecord | null>;
  /** Class and subject conversations of a year. */
  listGroupConversations(year: AcademicYearId): Promise<ConversationRecord[]>;
  listPrivateConversations(year: AcademicYearId, user: UserId): Promise<ConversationRecord[]>;
  /**
   * ATOMIC insert-or-return-existing on the natural key: class = (year), subject = (subject),
   * private = (year, userLow, userHigh). A database adapter MUST rely on the partial unique indexes.
   */
  findOrCreateConversation(
    candidate: ConversationRecord,
  ): Promise<{ record: ConversationRecord; created: boolean }>;

  getMessage(id: MessageId): Promise<MessageRecord | null>;
  findByClientMessageId(
    conversation: ConversationId,
    sender: UserId,
    clientMessageId: string,
  ): Promise<MessageRecord | null>;
  /** ATOMIC on (conversationId, senderId, clientMessageId). */
  insertMessageIfAbsent(
    candidate: MessageRecord,
  ): Promise<{ record: MessageRecord; created: boolean }>;
  /** Newest first, strictly before `before`, not later than `notAfter`. */
  listMessages(
    conversation: ConversationId,
    options: { before?: { createdAt: string; id: string }; notAfter?: string; limit: number },
  ): Promise<MessageRecord[]>;
  /** ATOMIC: stores the previous body as a server-only revision. Null if missing or deleted. */
  editMessage(id: MessageId, body: string, editedAt: string): Promise<MessageRecord | null>;
  /** Tombstone: body becomes '[deleted]'. Idempotent. */
  softDeleteMessage(id: MessageId, deletedAt: string, by: UserId): Promise<MessageRecord | null>;
  findMessagesByAttachment(file: FileId): Promise<MessageRecord[]>;

  getReadState(conversation: ConversationId, user: UserId): Promise<ReadStateRecord | null>;
  /** ATOMIC and monotonic: never moves the cursor backwards. */
  advanceReadState(next: ReadStateRecord): Promise<ReadStateRecord>;
  /** Not-deleted messages from other people after the read cursor. */
  countUnread(conversation: ConversationId, user: UserId): Promise<number>;
}

export interface MembershipWindow {
  joinedAt: string;
  endedAt: string | null;
}

/**
 * What `ClassroomPort` does not yet offer (to be provided by Member 2 / identity; see
 * CONTRACT_PROPOSAL.md). `endedAt` is required to honour D-028 in archived years.
 */
export interface ConversationDirectory {
  isApproved(user: UserId): Promise<boolean>;
  getProfileSummaries(users: readonly UserId[]): Promise<ProfileSummary[]>;
  getMembershipWindow(user: UserId, year: AcademicYearId): Promise<MembershipWindow | null>;
  getEnrollmentWindow(user: UserId, subject: SubjectId): Promise<MembershipWindow | null>;
  listSubjects(year: AcademicYearId): Promise<Subject[]>;
}
