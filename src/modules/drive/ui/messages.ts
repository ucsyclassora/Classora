/** Module-local catalogs (Burmese = first draft, needs native review). */
export const en = {
  'drive.title': 'Cloud storage (Google Drive)',
  'drive.intro':
    'Files are stored in a Google Drive folder owned by the school. Only the Owner can connect or disconnect it.',
  'drive.status.disabled':
    'Not set up. The Google credentials have not been configured on the server yet.',
  'drive.status.none': 'Not connected.',
  'drive.status.active': 'Connected as {account} since {since}.',
  'drive.status.error': 'The connection stopped working and must be reconnected.',
  'drive.status.revoked': 'Disconnected.',
  'drive.action.connect': 'Connect Google Drive',
  'drive.action.reconnect': 'Reconnect',
  'drive.action.disconnect': 'Disconnect',
  'drive.action.confirmDisconnect':
    'Disconnect cloud storage? Uploads and downloads will stop until it is connected again.',
  'drive.action.confirmYes': 'Yes, disconnect',
  'drive.action.cancel': 'Cancel',
  'drive.action.working': 'Working…',
  'drive.scope': 'The app can only see files it created itself (limited “drive.file” permission).',
  'drive.result.connected': 'Google Drive connected.',
  'drive.result.error_denied': 'Access was not granted. Nothing was connected.',
  'drive.result.error_state': 'The sign-in session expired. Please try again.',
  'drive.result.error_scope':
    'Google granted more access than allowed, so it was revoked. Please try again.',
  'drive.result.error_exchange': 'Google could not complete the connection. Please try again.',
  'drive.result.error_no_refresh_token':
    'Google did not provide long-term access. Please try again.',
  'drive.result.error_folder': 'The configured Drive folder is not reachable with this permission.',
  'drive.result.error_unavailable': 'Google is temporarily unavailable. Please try again.',
  'derr.auth.forbidden': 'Only the Owner can manage cloud storage.',
  'derr.auth.reauth_required': 'Please sign in again, then retry.',
  'derr.drive.not_configured': 'Cloud storage is not set up yet.',
  'derr.generic': 'Something went wrong. Please try again.',
  'derr.network': 'Network problem. Please check your connection.',
} as const;
export type DriveMessageKey = keyof typeof en;

export const my: Readonly<Record<DriveMessageKey, string>> = {
  'drive.title': 'Cloud သိုလှောင်မှု (Google Drive)',
  'drive.intro': 'ဖိုင်များကို ကျောင်းပိုင် Google Drive ဖိုလ်ဒါတွင် သိမ်းဆည်းသည်။ ပိုင်ရှင်သာ ချိတ်ဆက်ခြင်း/ဖြုတ်ခြင်း လုပ်နိုင်သည်။',
  'drive.status.disabled': 'မတပ်ဆင်ရသေးပါ။ Google အချက်အလက်များကို ဆာဗာတွင် မသတ်မှတ်ရသေးပါ။',
  'drive.status.none': 'မချိတ်ဆက်ရသေးပါ။',
  'drive.status.active': '{since} မှစ၍ {account} အဖြစ် ချိတ်ဆက်ထားသည်။',
  'drive.status.error': 'ချိတ်ဆက်မှု အလုပ်မလုပ်တော့ပါ။ ပြန်ချိတ်ရန် လိုသည်။',
  'drive.status.revoked': 'ဖြုတ်ထားသည်။',
  'drive.action.connect': 'Google Drive ချိတ်ဆက်ရန်',
  'drive.action.reconnect': 'ပြန်ချိတ်ရန်',
  'drive.action.disconnect': 'ဖြုတ်ရန်',
  'drive.action.confirmDisconnect': 'cloud သိုလှောင်မှုကို ဖြုတ်မလား။ ပြန်မချိတ်မချင်း တင်/ဒေါင်းလုဒ် မရပါ။',
  'drive.action.confirmYes': 'ဟုတ်ကဲ့၊ ဖြုတ်မည်',
  'drive.action.cancel': 'မလုပ်တော့ပါ',
  'drive.action.working': 'လုပ်ဆောင်နေသည်…',
  'drive.scope': 'အက်ပ်သည် ၎င်းကိုယ်တိုင် ဖန်တီးသော ဖိုင်များကိုသာ မြင်နိုင်သည် (ကန့်သတ် “drive.file” ခွင့်ပြုချက်)။',
  'drive.result.connected': 'Google Drive ချိတ်ဆက်ပြီးပါပြီ။',
  'drive.result.error_denied': 'ခွင့်ပြုချက် မပေးခဲ့ပါ။ ဘာမျှ မချိတ်ဆက်ပါ။',
  'drive.result.error_state': 'ဝင်ရောက်မှု သက်တမ်းကုန်သွားသည်။ ထပ်ကြိုးစားပါ။',
  'drive.result.error_scope': 'Google က ခွင့်ပြုထားသည်ထက် ပိုပေးသဖြင့် ပြန်ရုပ်သိမ်းလိုက်သည်။ ထပ်ကြိုးစားပါ။',
  'drive.result.error_exchange': 'Google နှင့် ချိတ်ဆက်မှု မပြီးစီးပါ။ ထပ်ကြိုးစားပါ။',
  'drive.result.error_no_refresh_token': 'Google က ရေရှည်ဝင်ခွင့် မပေးပါ။ ထပ်ကြိုးစားပါ။',
  'drive.result.error_folder': 'သတ်မှတ်ထားသော Drive ဖိုလ်ဒါကို ဤခွင့်ပြုချက်ဖြင့် မရောက်နိုင်ပါ။',
  'drive.result.error_unavailable': 'Google ယာယီ မရနိုင်ပါ။ ထပ်ကြိုးစားပါ။',
  'derr.auth.forbidden': 'ပိုင်ရှင်သာ cloud သိုလှောင်မှုကို စီမံနိုင်သည်။',
  'derr.auth.reauth_required': 'ကျေးဇူးပြု၍ ပြန်ဝင်ပြီး ထပ်ကြိုးစားပါ။',
  'derr.drive.not_configured': 'cloud သိုလှောင်မှု မတပ်ဆင်ရသေးပါ။',
  'derr.generic': 'တစ်စုံတစ်ခု မှားယွင်းသွားသည်။ ထပ်ကြိုးစားပါ။',
  'derr.network': 'ကွန်ယက်ပြဿနာ။ ချိတ်ဆက်မှုကို စစ်ဆေးပါ။',
};

export type DriveT = (
  key: DriveMessageKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;
export function createDriveT(locale: 'en' | 'my'): DriveT {
  const c = locale === 'my' ? my : en;
  return (key, vars) => {
    const tpl = c[key] ?? en[key];
    return vars === undefined
      ? tpl
      : tpl.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m));
  };
}
export function driveErrorText(t: DriveT, code: string, message: string): string {
  if (code === 'REAUTH_REQUIRED') return t('derr.auth.reauth_required');
  if (code === 'NETWORK') return t('derr.network');
  if (code === 'FORBIDDEN') return t('derr.auth.forbidden');
  const k = `derr.${message}`;
  return k in en ? t(k as DriveMessageKey) : t('derr.generic');
}
