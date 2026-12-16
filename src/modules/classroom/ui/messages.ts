import type { Locale } from '@/shared/contracts';
import { createTranslator, hasMessage, type MessageKey } from '@/shared/i18n';

/** Module-local catalog (English + Burmese, Unicode Myanmar). Burmese strings need native review. */
const en = {
  'cr.saved': 'Your changes were saved.',
  'cr.edit': 'Edit',
  'cr.save': 'Save changes',
  'cr.back': 'Back',
  'cr.none': 'None',
  'cr.status.planned': 'Planned',
  'cr.status.active': 'Active',
  'cr.status.archived': 'Archived',

  'cr.tab.overview': 'Overview',
  'cr.overview.title': 'Classroom',
  'cr.overview.settings': 'Classroom settings',
  'cr.overview.name': 'Classroom name',
  'cr.overview.description': 'Description',
  'cr.overview.timezone': 'Default time zone',
  'cr.overview.locale': 'Default language',
  'cr.overview.active_year': 'Active academic year',
  'cr.overview.no_active_year': 'There is no active academic year yet.',
  'cr.overview.subjects_link': 'Subjects',
  'cr.overview.years_link': 'Academic years',

  'cr.years.title': 'Academic years',
  'cr.years.mine': 'My academic years',
  'cr.years.mine_empty': 'You have not been a member of any academic year yet.',
  'cr.years.all': 'All academic years',
  'cr.years.create': 'Create an academic year',
  'cr.years.label': 'Name (for example 2027)',
  'cr.years.starts': 'Starts on',
  'cr.years.ends': 'Ends on',
  'cr.years.created': 'The academic year was created.',
  'cr.years.activate': 'Make this the active year',
  'cr.years.activate_confirm':
    'Make this the active academic year? Only one year can be active at a time.',
  'cr.years.activated': 'The academic year is now active.',
  'cr.years.edit_planned_only': 'Only planned years can be edited. Archived years are read-only.',
  'cr.years.open': 'Open',
  'cr.years.archive_note': 'Archiving a year is not available yet.',

  'cr.members.title': 'Members of this year',
  'cr.members.add': 'Add a member',
  'cr.members.pick': 'Approved account',
  'cr.members.added': 'The member was added to this year.',
  'cr.members.end': 'End membership',
  'cr.members.end_confirm': 'End this membership? Their subject enrollments in this year end too.',
  'cr.members.ended': 'The membership was ended.',
  'cr.members.reason': 'Reason (optional)',
  'cr.members.empty': 'No members yet.',
  'cr.members.current': 'Current',
  'cr.members.former': 'Ended',
  'cr.members.no_candidates': 'Every approved account is already a member of this year.',

  'cr.subjects.title': 'Subjects',
  'cr.subjects.empty': 'No subjects yet.',
  'cr.subjects.create': 'Add a subject',
  'cr.subjects.name': 'Name',
  'cr.subjects.code': 'Code (optional)',
  'cr.subjects.description': 'Description (optional)',
  'cr.subjects.active': 'Active',
  'cr.subjects.inactive': 'Inactive',
  'cr.subjects.created': 'The subject was added.',
  'cr.subjects.year_read_only': 'Subjects can only be changed in the active academic year.',
  'cr.subjects.manage': 'Manage',
  'cr.subjects.is_active': 'Subject is active',

  'cr.enrollments.title': 'Enrolled members',
  'cr.enrollments.save': 'Save enrollments',
  'cr.enrollments.saved': 'Enrollments were saved.',
  'cr.enrollments.all': 'Enroll every current member',
  'cr.enrollments.all_confirm': 'Enroll every current member of this year in this subject?',
  'cr.enrollments.empty': 'There are no current members to enroll.',

  'classroom.error.only_planned_editable': 'Only planned academic years can be edited.',
  'classroom.error.only_planned_activatable': 'Only a planned academic year can be activated.',
  'classroom.error.another_year_active': 'Another academic year is already active.',
  'classroom.error.membership_already_ended': 'This membership has already ended.',
  'classroom.error.not_year_members': 'Only current members of this academic year can be enrolled.',
  conflict:
    'This conflicts with the current state (for example a duplicate name). Refresh and try again.',
  'code.VALIDATION_FAILED': 'Some values are not valid.',
  'code.UNAUTHENTICATED': 'Please sign in to continue.',
  'code.FORBIDDEN': 'You are not allowed to do this.',
  'code.NOT_FOUND': 'Not found.',
  'code.CONFLICT':
    'This conflicts with the current state (for example a duplicate name). Refresh and try again.',
  'code.PRECONDITION_FAILED': 'This cannot be done right now.',
  'code.RATE_LIMITED': 'Too many attempts. Please wait and try again.',
  'code.ACCOUNT_PENDING': 'Your account is waiting for approval.',
  'code.ACCOUNT_REJECTED': 'Your registration was not approved.',
  'code.ACCOUNT_SUSPENDED': 'Your account is suspended.',
  'code.ACCOUNT_DISABLED': 'Your account is disabled.',
  'code.ARCHIVE_READ_ONLY': 'This academic year is read-only.',
  'code.SERVICE_UNAVAILABLE': 'The service is temporarily unavailable.',
  'code.UPSTREAM_ERROR': 'The service is temporarily unavailable.',
  'code.INTERNAL': 'Something went wrong. Please try again.',
  'form.working': 'Working…',
} as const;

export type ClassroomMessageKey = keyof typeof en;

const my: Record<ClassroomMessageKey, string> = {
  'cr.saved': 'သင့်ပြောင်းလဲမှုများကို သိမ်းပြီးပါပြီ။',
  'cr.edit': 'ပြင်ရန်',
  'cr.save': 'ပြောင်းလဲမှုများ သိမ်းမည်',
  'cr.back': 'ပြန်သွားရန်',
  'cr.none': 'မရှိပါ',
  'cr.status.planned': 'စီစဉ်ထားသည်',
  'cr.status.active': 'လက်ရှိ',
  'cr.status.archived': 'သိမ်းဆည်းပြီး',

  'cr.tab.overview': 'အနှစ်ချုပ်',
  'cr.overview.title': 'စာသင်ခန်း',
  'cr.overview.settings': 'စာသင်ခန်း ဆက်တင်များ',
  'cr.overview.name': 'စာသင်ခန်း အမည်',
  'cr.overview.description': 'ဖော်ပြချက်',
  'cr.overview.timezone': 'မူလ အချိန်ဇုန်',
  'cr.overview.locale': 'မူလ ဘာသာစကား',
  'cr.overview.active_year': 'လက်ရှိ ပညာသင်နှစ်',
  'cr.overview.no_active_year': 'လက်ရှိ ပညာသင်နှစ် မရှိသေးပါ။',
  'cr.overview.subjects_link': 'ဘာသာရပ်များ',
  'cr.overview.years_link': 'ပညာသင်နှစ်များ',

  'cr.years.title': 'ပညာသင်နှစ်များ',
  'cr.years.mine': 'ကျွန်ုပ်၏ ပညာသင်နှစ်များ',
  'cr.years.mine_empty': 'သင်သည် မည်သည့် ပညာသင်နှစ်၏ အဖွဲ့ဝင်မျှ မဖြစ်သေးပါ။',
  'cr.years.all': 'ပညာသင်နှစ် အားလုံး',
  'cr.years.create': 'ပညာသင်နှစ်အသစ် ဖန်တီးရန်',
  'cr.years.label': 'အမည် (ဥပမာ 2027)',
  'cr.years.starts': 'စတင်သည့်ရက်',
  'cr.years.ends': 'ပြီးဆုံးသည့်ရက်',
  'cr.years.created': 'ပညာသင်နှစ်ကို ဖန်တီးပြီးပါပြီ။',
  'cr.years.activate': 'ဤနှစ်ကို လက်ရှိနှစ်အဖြစ် သတ်မှတ်မည်',
  'cr.years.activate_confirm': 'ဤပညာသင်နှစ်ကို လက်ရှိနှစ်အဖြစ် သတ်မှတ်မလား။ တစ်ကြိမ်လျှင် တစ်နှစ်သာ လက်ရှိဖြစ်နိုင်ပါသည်။',
  'cr.years.activated': 'ပညာသင်နှစ်သည် ယခု လက်ရှိ ဖြစ်ပါပြီ။',
  'cr.years.edit_planned_only':
    'စီစဉ်ထားသော နှစ်များကိုသာ ပြင်နိုင်ပါသည်။ သိမ်းဆည်းပြီးသော နှစ်များသည် ဖတ်ရန်သာ ဖြစ်သည်။',
  'cr.years.open': 'ဖွင့်ကြည့်ရန်',
  'cr.years.archive_note': 'နှစ်ကို သိမ်းဆည်းခြင်း လုပ်ဆောင်ချက်ကို မကြာမီ ထည့်သွင်းပါမည်။',

  'cr.members.title': 'ဤနှစ်၏ အဖွဲ့ဝင်များ',
  'cr.members.add': 'အဖွဲ့ဝင် ထည့်ရန်',
  'cr.members.pick': 'အတည်ပြုပြီး အကောင့်',
  'cr.members.added': 'အဖွဲ့ဝင်ကို ဤနှစ်သို့ ထည့်ပြီးပါပြီ။',
  'cr.members.end': 'အဖွဲ့ဝင်ဖြစ်မှု ပြီးဆုံးစေမည်',
  'cr.members.end_confirm': 'ဤအဖွဲ့ဝင်ဖြစ်မှုကို ပြီးဆုံးစေမလား။ ဤနှစ်ရှိ ဘာသာရပ် စာရင်းသွင်းမှုများလည်း ပြီးဆုံးပါမည်။',
  'cr.members.ended': 'အဖွဲ့ဝင်ဖြစ်မှုကို ပြီးဆုံးစေပြီးပါပြီ။',
  'cr.members.reason': 'အကြောင်းပြချက် (မဖြည့်လည်းရ)',
  'cr.members.empty': 'အဖွဲ့ဝင် မရှိသေးပါ။',
  'cr.members.current': 'လက်ရှိ',
  'cr.members.former': 'ပြီးဆုံးပြီ',
  'cr.members.no_candidates': 'အတည်ပြုပြီး အကောင့်အားလုံးသည် ဤနှစ်၏ အဖွဲ့ဝင်များ ဖြစ်နေပြီ။',

  'cr.subjects.title': 'ဘာသာရပ်များ',
  'cr.subjects.empty': 'ဘာသာရပ် မရှိသေးပါ။',
  'cr.subjects.create': 'ဘာသာရပ် ထည့်ရန်',
  'cr.subjects.name': 'အမည်',
  'cr.subjects.code': 'ကုဒ် (မဖြည့်လည်းရ)',
  'cr.subjects.description': 'ဖော်ပြချက် (မဖြည့်လည်းရ)',
  'cr.subjects.active': 'အသုံးပြုနေသည်',
  'cr.subjects.inactive': 'မသုံးတော့ပါ',
  'cr.subjects.created': 'ဘာသာရပ်ကို ထည့်ပြီးပါပြီ။',
  'cr.subjects.year_read_only': 'ဘာသာရပ်များကို လက်ရှိ ပညာသင်နှစ်တွင်သာ ပြောင်းလဲနိုင်ပါသည်။',
  'cr.subjects.manage': 'စီမံရန်',
  'cr.subjects.is_active': 'ဘာသာရပ်ကို အသုံးပြုနေသည်',

  'cr.enrollments.title': 'စာရင်းသွင်းထားသော အဖွဲ့ဝင်များ',
  'cr.enrollments.save': 'စာရင်းသွင်းမှုများ သိမ်းမည်',
  'cr.enrollments.saved': 'စာရင်းသွင်းမှုများကို သိမ်းပြီးပါပြီ။',
  'cr.enrollments.all': 'လက်ရှိ အဖွဲ့ဝင်အားလုံးကို စာရင်းသွင်းမည်',
  'cr.enrollments.all_confirm': 'ဤနှစ်၏ လက်ရှိ အဖွဲ့ဝင်အားလုံးကို ဤဘာသာရပ်တွင် စာရင်းသွင်းမလား။',
  'cr.enrollments.empty': 'စာရင်းသွင်းရန် လက်ရှိ အဖွဲ့ဝင် မရှိပါ။',

  'classroom.error.only_planned_editable': 'စီစဉ်ထားသော ပညာသင်နှစ်များကိုသာ ပြင်နိုင်ပါသည်။',
  'classroom.error.only_planned_activatable': 'စီစဉ်ထားသော ပညာသင်နှစ်ကိုသာ လက်ရှိနှစ်အဖြစ် သတ်မှတ်နိုင်ပါသည်။',
  'classroom.error.another_year_active': 'အခြားပညာသင်နှစ်တစ်ခု လက်ရှိ ဖြစ်နေပြီ။',
  'classroom.error.membership_already_ended': 'ဤအဖွဲ့ဝင်ဖြစ်မှု ပြီးဆုံးပြီးသား ဖြစ်သည်။',
  'classroom.error.not_year_members': 'ဤပညာသင်နှစ်၏ လက်ရှိ အဖွဲ့ဝင်များကိုသာ စာရင်းသွင်းနိုင်ပါသည်။',
  conflict: 'လက်ရှိအခြေအနေနှင့် ဆန့်ကျင်နေပါသည် (ဥပမာ အမည်ထပ်နေခြင်း)။ စာမျက်နှာကို ပြန်ဖွင့်ပြီး ထပ်ကြိုးစားပါ။',
  'code.VALIDATION_FAILED': 'ထည့်သွင်းသော တန်ဖိုးအချို့ မမှန်ကန်ပါ။',
  'code.UNAUTHENTICATED': 'ဆက်လက်ရန် ဝင်ရောက်ပါ။',
  'code.FORBIDDEN': 'ပြုလုပ်ခွင့် မရှိပါ။',
  'code.NOT_FOUND': 'ရှာမတွေ့ပါ။',
  'code.CONFLICT': 'လက်ရှိအခြေအနေနှင့် ဆန့်ကျင်နေပါသည် (ဥပမာ အမည်ထပ်နေခြင်း)။ စာမျက်နှာကို ပြန်ဖွင့်ပြီး ထပ်ကြိုးစားပါ။',
  'code.PRECONDITION_FAILED': 'ယခု ပြုလုပ်၍ မရနိုင်သေးပါ။',
  'code.RATE_LIMITED': 'ကြိုးစားမှု များလွန်းပါသည်။ ခဏစောင့်ပြီး ထပ်ကြိုးစားပါ။',
  'code.ACCOUNT_PENDING': 'သင့်အကောင့်သည် အတည်ပြုချက်ကို စောင့်ဆိုင်းနေသည်။',
  'code.ACCOUNT_REJECTED': 'သင့်စာရင်းသွင်းမှုကို အတည်မပြုခဲ့ပါ။',
  'code.ACCOUNT_SUSPENDED': 'သင့်အကောင့်ကို ယာယီရပ်ဆိုင်းထားသည်။',
  'code.ACCOUNT_DISABLED': 'သင့်အကောင့်ကို ပိတ်ထားသည်။',
  'code.ARCHIVE_READ_ONLY': 'ဤပညာသင်နှစ်သည် ဖတ်ရန်သာ ဖြစ်သည်။',
  'code.SERVICE_UNAVAILABLE': 'ဝန်ဆောင်မှုကို ယာယီ အသုံးမပြုနိုင်ပါ။',
  'code.UPSTREAM_ERROR': 'ဝန်ဆောင်မှုကို ယာယီ အသုံးမပြုနိုင်ပါ။',
  'code.INTERNAL': 'တစ်ခုခု မှားယွင်းသွားပါသည်။ ထပ်မံကြိုးစားပါ။',
  'form.working': 'လုပ်ဆောင်နေသည်…',
};

const catalogs: Record<Locale, Readonly<Record<string, string>>> = { en, my };
export type ClassroomKey = ClassroomMessageKey | MessageKey;
export type ClassroomTranslator = (
  key: ClassroomKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

export function createClassroomT(locale: Locale): ClassroomTranslator {
  const shared = createTranslator(locale);
  return (key, vars) => {
    const own = catalogs[locale][key] ?? catalogs.en[key];
    if (own === undefined) return shared(key as MessageKey, vars);
    return vars === undefined
      ? own
      : own.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m));
  };
}

/** Raw database text is never shown: unknown messages fall back to a stable per-code key. */
export function errorMessageKey(error: { code: string; message: string }): ClassroomKey {
  if (error.message in en || hasMessage('en', error.message)) return error.message as ClassroomKey;
  const byCode = `code.${error.code}`;
  return (byCode in en ? byCode : 'code.INTERNAL') as ClassroomKey;
}

export const classroomCatalog = (locale: Locale): Readonly<Record<string, string>> =>
  catalogs[locale];
