/**
 * Module-local English/Burmese text for chat, calendar-nav and shared error wording.
 * Burmese strings are a first draft and need review by a native speaker before release.
 */

const en = {
  'nav.chat': 'Chat',
  'nav.calendar': 'Calendar',
  'nav.notifications': 'Notifications',
  'chat.title': 'Chat',
  'chat.conversations': 'Conversations',
  'chat.class': 'Class chat',
  'chat.subject': 'Subject chat',
  'chat.private': 'Private chat',
  'chat.newPrivate': 'New private chat',
  'chat.choosePerson': 'Choose a person',
  'chat.start': 'Start chat',
  'chat.empty': 'No conversations yet.',
  'chat.noMessages': 'No messages yet. Say hello.',
  'chat.select': 'Select a conversation.',
  'chat.back': 'Back to conversations',
  'chat.placeholder': 'Write a message',
  'chat.send': 'Send',
  'chat.sending': 'Sending…',
  'chat.failed': 'Not sent',
  'chat.retry': 'Retry',
  'chat.edit': 'Edit',
  'chat.save': 'Save',
  'chat.cancel': 'Cancel',
  'chat.delete': 'Delete',
  'chat.moderate': 'Remove as moderator',
  'chat.edited': 'edited',
  'chat.deleted': 'Message removed',
  'chat.older': 'Load older messages',
  'chat.readOnly': 'This academic year is archived. Chat is read-only.',
  'chat.unread': '{count} unread',
  'chat.attachment': 'Attachment',
  'chat.polling': 'Live updates are off. Refreshing every 15 seconds.',
  'chat.formerMember': 'Former member',
  'err.FORBIDDEN': 'You do not have permission to do that.',
  'err.NOT_FOUND': 'That item is not available.',
  'err.RATE_LIMITED': 'Too many requests. Please wait a moment.',
  'err.ARCHIVE_READ_ONLY': 'This academic year is archived and read-only.',
  'err.VALIDATION_FAILED': 'Please check what you entered.',
  'err.PRECONDITION_FAILED': 'That is not possible right now.',
  'err.CONFLICT': 'That item changed. Please refresh.',
  'err.SERVICE_UNAVAILABLE': 'The service is not reachable. Please try again.',
  'err.default': 'Something went wrong. Please try again.',
} as const;

export type ChatTextKey = keyof typeof en;

const my: Record<ChatTextKey, string> = {
  'nav.chat': 'စကားပြော',
  'nav.calendar': 'ပြက္ခဒိန်',
  'nav.notifications': 'အကြောင်းကြားချက်များ',
  'chat.title': 'စကားပြော',
  'chat.conversations': 'ပြောဆိုမှုများ',
  'chat.class': 'အတန်းချတ်',
  'chat.subject': 'ဘာသာရပ်ချတ်',
  'chat.private': 'ကိုယ်ပိုင်ချတ်',
  'chat.newPrivate': 'ကိုယ်ပိုင်ချတ် အသစ်',
  'chat.choosePerson': 'လူတစ်ဦးကို ရွေးပါ',
  'chat.start': 'စတင်ပါ',
  'chat.empty': 'ပြောဆိုမှု မရှိသေးပါ။',
  'chat.noMessages': 'မက်ဆေ့ချ် မရှိသေးပါ။ နှုတ်ဆက်လိုက်ပါ။',
  'chat.select': 'ပြောဆိုမှုတစ်ခု ရွေးပါ။',
  'chat.back': 'ပြောဆိုမှုများသို့ ပြန်သွားရန်',
  'chat.placeholder': 'မက်ဆေ့ချ် ရေးပါ',
  'chat.send': 'ပို့ရန်',
  'chat.sending': 'ပို့နေသည်…',
  'chat.failed': 'မပို့နိုင်ပါ',
  'chat.retry': 'ထပ်ကြိုးစားရန်',
  'chat.edit': 'ပြင်ရန်',
  'chat.save': 'သိမ်းရန်',
  'chat.cancel': 'မလုပ်တော့ပါ',
  'chat.delete': 'ဖျက်ရန်',
  'chat.moderate': 'စီမံသူအဖြစ် ဖယ်ရှားရန်',
  'chat.edited': 'ပြင်ထားသည်',
  'chat.deleted': 'မက်ဆေ့ချ်ကို ဖယ်ရှားထားသည်',
  'chat.older': 'ယခင်မက်ဆေ့ချ်များ ဖော်ရန်',
  'chat.readOnly': 'ဤပညာသင်နှစ်ကို သိမ်းဆည်းပြီးဖြစ်သည်။ ဖတ်ရန်သာ ဖြစ်သည်။',
  'chat.unread': 'မဖတ်ရသေး {count}',
  'chat.attachment': 'ပူးတွဲဖိုင်',
  'chat.polling': 'တိုက်ရိုက်အပ်ဒိတ် ပိတ်ထားသည်။ ၁၅ စက္ကန့်တစ်ကြိမ် ပြန်လည်စစ်ဆေးနေသည်။',
  'chat.formerMember': 'ယခင်အဖွဲ့ဝင်',
  'err.FORBIDDEN': 'ဤလုပ်ဆောင်ချက်အတွက် ခွင့်ပြုချက် မရှိပါ။',
  'err.NOT_FOUND': 'ထိုအချက်အလက်ကို မရနိုင်ပါ။',
  'err.RATE_LIMITED': 'တောင်းဆိုမှု များလွန်းသည်။ ခဏစောင့်ပါ။',
  'err.ARCHIVE_READ_ONLY': 'ဤပညာသင်နှစ်ကို သိမ်းဆည်းပြီး ဖတ်ရန်သာ ဖြစ်သည်။',
  'err.VALIDATION_FAILED': 'ထည့်သွင်းထားသည်များကို စစ်ဆေးပါ။',
  'err.PRECONDITION_FAILED': 'ယခု မဖြစ်နိုင်ပါ။',
  'err.CONFLICT': 'အချက်အလက် ပြောင်းလဲသွားသည်။ ပြန်လည်ဖွင့်ပါ။',
  'err.SERVICE_UNAVAILABLE': 'ဝန်ဆောင်မှုသို့ မချိတ်ဆက်နိုင်ပါ။ ထပ်ကြိုးစားပါ။',
  'err.default': 'တစ်ခုခု မှားယွင်းသွားသည်။ ထပ်ကြိုးစားပါ။',
};

export type TextFn<K extends string> = (key: K, vars?: Record<string, string | number>) => string;

export function makeText<K extends string>(
  catalogs: { en: Record<K, string>; my: Record<K, string> },
  locale: 'en' | 'my',
): TextFn<K> {
  return (key, vars) => {
    const template = catalogs[locale][key] ?? catalogs.en[key];
    return vars === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
  };
}

export const CHAT_CATALOGS = { en, my } as const;

/** Maps an API error code to wording; unknown codes get a generic message. */
export function errorText(t: TextFn<ChatTextKey>, code: string): string {
  const key = `err.${code}`;
  return key in en ? t(key as ChatTextKey) : t('err.default');
}
