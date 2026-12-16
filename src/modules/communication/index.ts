/** Public surface of the communication module. Other modules and `src/app` import only from here. */
export { createChatService } from './service';
export type { ChatService, ChatServiceDeps } from './service';
export { createChatHandlers } from './http';
export {
  getChatRequestDeps,
  getChatService,
  getConversationAudience,
  messageAttachmentResolver,
} from './server';
export type { ChatRequestDeps } from './http';
export { createMessageAttachmentResolver, createConversationAudience } from './integration';
export { createConversationSubscriber, conversationTopic } from './realtime';
export type { ConversationSubscriber, RealtimeClientLike } from './realtime';
export type {
  ChatRepository,
  ConversationDirectory,
  ConversationRecord,
  MessageRecord,
  ReadStateRecord,
} from './ports';
export { ChatScreen, httpChatApi } from './ui/ChatScreen';
export { ChatScreenLive } from './ui/ChatScreenLive';
export type { ChatApi, Viewer } from './ui/ChatScreen';
export { SectionShell } from './ui/SectionShell';
export { useChatText, makeText } from './i18n';
