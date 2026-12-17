/** Pure catalogs and helpers (no React, so tests can import them). Module-local English/Burmese text for notifications. Burmese is a first draft needing native review. */

const en = {
  'n.title': 'Notifications',
  'n.empty': 'No notifications yet.',
  'n.markAll': 'Mark all as read',
  'n.markOne': 'Mark as read',
  'n.unread': 'Unread',
  'n.loadMore': 'Load more',
  'n.prefs': 'Notification settings',
  'n.prefsHelp': 'Notifications appear inside Classora only. Email and push are not available.',
  'n.saved': 'Saved.',
  'n.announce': 'Send an announcement',
  'n.announceTitle': 'Title',
  'n.announceBody': 'Message',
  'n.announceSend': 'Send to the class',
  'n.announceDone': 'Sent to {count} people.',
  'n.open': 'Open',
  'n.type.account.requested': 'A new account is waiting for your approval.',
  'n.type.account.approved': 'Your account was approved.',
  'n.type.account.rejected': 'Your account request was not approved.',
  'n.type.account.suspended': 'Your account was suspended.',
  'n.type.assignment.published': 'A new assignment was published.',
  'n.type.assignment.due_soon': 'An assignment is due soon.',
  'n.type.grade.released': 'A grade was released.',
  'n.type.event.created': 'A new event was added to the calendar.',
  'n.type.event.reminder': 'Reminder: an event is coming up.',
  'n.type.message.new': 'You have a new private message.',
  'n.type.announcement': 'Announcement',
  'n.cat.account.requested': 'New account requests',
  'n.cat.account.approved': 'Account approved',
  'n.cat.account.rejected': 'Account request rejected',
  'n.cat.account.suspended': 'Account suspended',
  'n.cat.assignment.published': 'New assignments',
  'n.cat.assignment.due_soon': 'Assignments due soon',
  'n.cat.grade.released': 'Grades released',
  'n.cat.event.created': 'New events',
  'n.cat.event.reminder': 'Event reminders',
  'n.cat.message.new': 'New private messages',
  'n.cat.announcement': 'Announcements',
  'err.FORBIDDEN': 'You do not have permission to do that.',
  'err.NOT_FOUND': 'That item is not available.',
  'err.RATE_LIMITED': 'Too many requests. Please wait a moment.',
  'err.ARCHIVE_READ_ONLY': 'This academic year is archived and read-only.',
  'err.VALIDATION_FAILED': 'Please check what you entered.',
  'err.PRECONDITION_FAILED': 'That is not possible right now.',
  'err.CONFLICT': 'That request is already in progress. Please wait.',
  'err.IDEMPOTENCY_KEY_REUSED': 'That request was already used with different content.',
  'err.SERVICE_UNAVAILABLE': 'The service is not reachable. Please try again.',
  'err.default': 'Something went wrong. Please try again.',
} as const;
export type NotificationTextKey = keyof typeof en;

const my: Record<NotificationTextKey, string> = {
  'n.title': 'အကြောင်းကြားချက်များ',
  'n.empty': 'အကြောင်းကြားချက် မရှိသေးပါ။',
  'n.markAll': 'အားလုံး ဖတ်ပြီးအဖြစ် မှတ်ရန်',
  'n.markOne': 'ဖတ်ပြီးအဖြစ် မှတ်ရန်',
  'n.unread': 'မဖတ်ရသေး',
  'n.loadMore': 'ထပ်ဖော်ရန်',
  'n.prefs': 'အကြောင်းကြားချက် ဆက်တင်',
  'n.prefsHelp': 'အကြောင်းကြားချက်များကို Classora အတွင်း၌သာ ပြသသည်။ အီးမေးလ်နှင့် push မရနိုင်ပါ။',
  'n.saved': 'သိမ်းပြီးပါပြီ။',
  'n.announce': 'ကြေညာချက် ပို့ရန်',
  'n.announceTitle': 'ခေါင်းစဉ်',
  'n.announceBody': 'မက်ဆေ့ချ်',
  'n.announceSend': 'အတန်းသို့ ပို့ရန်',
  'n.announceDone': 'လူ {count} ဦးထံ ပို့ပြီးပါပြီ။',
  'n.open': 'ဖွင့်ရန်',
  'n.type.account.requested': 'အကောင့်အသစ်တစ်ခု သင့်အတည်ပြုချက်ကို စောင့်နေပါသည်။',
  'n.type.account.approved': 'သင့်အကောင့်ကို အတည်ပြုပြီးပါပြီ။',
  'n.type.account.rejected': 'သင့်အကောင့်တောင်းဆိုမှုကို အတည်မပြုပါ။',
  'n.type.account.suspended': 'သင့်အကောင့်ကို ယာယီရပ်ဆိုင်းထားသည်။',
  'n.type.assignment.published': 'လက်ရှိအလုပ်အသစ် ထုတ်ပြန်ထားသည်။',
  'n.type.assignment.due_soon': 'အလုပ်တစ်ခု မကြာမီ စာရင်းသွင်းရမည်။',
  'n.type.grade.released': 'အမှတ်တစ်ခု ထုတ်ပြန်ပြီးပါပြီ။',
  'n.type.event.created': 'ပြက္ခဒိန်တွင် ဖြစ်ရပ်အသစ် ထည့်ထားသည်။',
  'n.type.event.reminder': 'သတိပေးချက် - ဖြစ်ရပ်တစ်ခု မကြာမီ ရောက်လာမည်။',
  'n.type.message.new': 'ကိုယ်ပိုင်မက်ဆေ့ချ် အသစ်ရှိသည်။',
  'n.type.announcement': 'ကြေညာချက်',
  'n.cat.account.requested': 'အကောင့်အသစ် တောင်းဆိုမှုများ',
  'n.cat.account.approved': 'အကောင့် အတည်ပြုခြင်း',
  'n.cat.account.rejected': 'အကောင့်တောင်းဆိုမှု ပယ်ချခြင်း',
  'n.cat.account.suspended': 'အကောင့် ရပ်ဆိုင်းခြင်း',
  'n.cat.assignment.published': 'အလုပ်အသစ်များ',
  'n.cat.assignment.due_soon': 'မကြာမီ ပြီးရမည့်အလုပ်များ',
  'n.cat.grade.released': 'ထုတ်ပြန်သော အမှတ်များ',
  'n.cat.event.created': 'ဖြစ်ရပ်အသစ်များ',
  'n.cat.event.reminder': 'ဖြစ်ရပ်သတိပေးချက်များ',
  'n.cat.message.new': 'ကိုယ်ပိုင်မက်ဆေ့ချ်အသစ်များ',
  'n.cat.announcement': 'ကြေညာချက်များ',
  'err.FORBIDDEN': 'ဤလုပ်ဆောင်ချက်အတွက် ခွင့်ပြုချက် မရှိပါ။',
  'err.NOT_FOUND': 'ထိုအချက်အလက်ကို မရနိုင်ပါ။',
  'err.RATE_LIMITED': 'တောင်းဆိုမှု များလွန်းသည်။ ခဏစောင့်ပါ။',
  'err.ARCHIVE_READ_ONLY': 'ဤပညာသင်နှစ်ကို သိမ်းဆည်းပြီး ဖတ်ရန်သာ ဖြစ်သည်။',
  'err.VALIDATION_FAILED': 'ထည့်သွင်းထားသည်များကို စစ်ဆေးပါ။',
  'err.PRECONDITION_FAILED': 'ယခု မဖြစ်နိုင်ပါ။',
  'err.CONFLICT': 'ထိုတောင်းဆိုမှု ဆောင်ရွက်နေဆဲဖြစ်သည်။ ခဏစောင့်ပါ။',
  'err.IDEMPOTENCY_KEY_REUSED': 'ထိုတောင်းဆိုမှုကို မတူညီသော အကြောင်းအရာဖြင့် အသုံးပြုပြီးဖြစ်သည်။',
  'err.SERVICE_UNAVAILABLE': 'ဝန်ဆောင်မှုသို့ မချိတ်ဆက်နိုင်ပါ။ ထပ်ကြိုးစားပါ။',
  'err.default': 'တစ်ခုခု မှားယွင်းသွားသည်။ ထပ်ကြိုးစားပါ။',
};

export const NOTIFICATION_CATALOGS = { en, my } as const;
export type NotificationText = (
  key: NotificationTextKey,
  vars?: Record<string, string | number>,
) => string;

export function makeNotificationText(locale: 'en' | 'my'): NotificationText {
  const catalogs: Record<'en' | 'my', Record<NotificationTextKey, string>> = { en, my };
  return (key, vars) => {
    const template = catalogs[locale][key] ?? en[key];
    return vars === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
  };
}

export function notificationErrorText(t: NotificationText, code: string): string {
  const key = `err.${code}`;
  return key in en ? t(key as NotificationTextKey) : t('err.default');
}
