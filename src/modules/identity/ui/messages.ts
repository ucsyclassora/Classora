import type { Locale } from '@/shared/contracts';
import { createTranslator, hasMessage, type MessageKey } from '@/shared/i18n';

/**
 * Module-local message catalog (English + Burmese, Unicode Myanmar only). The shared catalog is not extended from
 * here (it belongs to Member 1); lookups fall back to it for shared keys. Burmese strings need native review.
 */
const en = {
  'role.owner': 'Owner',
  'role.senior_admin': 'Senior Admin',
  'role.admin': 'Admin',
  'role.member': 'Member',
  'status.pending': 'Pending approval',
  'status.approved': 'Approved',
  'status.rejected': 'Not approved',
  'status.suspended': 'Suspended',
  'status.disabled': 'Disabled',

  'auth.email': 'Email',
  'auth.password': 'Password',
  'auth.password_hint': 'At least 10 characters',
  'auth.display_name': 'Display name',
  'auth.login.title': 'Sign in',
  'auth.login.submit': 'Sign in',
  'auth.login.remember': 'Remember me on this device',
  'auth.login.forgot': 'Forgot your password?',
  'auth.login.create': 'Create an account',
  'auth.register.title': 'Create your account',
  'auth.register.submit': 'Register',
  'auth.register.have_account': 'Already registered? Sign in',
  'auth.register.note':
    'After you confirm your email, an administrator must approve your account before you can enter the classroom.',
  'auth.check_email.title': 'Check your email',
  'auth.check_email.body':
    'If this address can be used, we have sent a link to confirm it. Open the link, then wait for an administrator to approve your account.',
  'auth.check_email.resend': 'Send the link again',
  'auth.check_email.resent': 'If this address can be used, a new link is on its way.',
  'auth.forgot.title': 'Reset your password',
  'auth.forgot.body': 'Enter your email address. If an account exists, we will send a reset link.',
  'auth.forgot.submit': 'Send reset link',
  'auth.forgot.sent': 'If an account exists for this address, a reset link is on its way.',
  'auth.reset.title': 'Choose a new password',
  'auth.reset.submit': 'Save new password',
  'auth.reset.done': 'Your password was changed. Please sign in.',
  'auth.link_invalid': 'This link is invalid or has expired. Please request a new one.',
  'auth.back_to_login': 'Back to sign in',
  'auth.signing_in': 'Signing in…',

  'me.title': 'My account',
  'me.display_name': 'Display name',
  'me.role': 'Role',
  'me.status': 'Account status',
  'me.language': 'Language',
  'me.theme': 'Theme',
  'me.save': 'Save changes',
  'me.saved': 'Your changes were saved.',
  'me.permissions': 'Your permissions',
  'me.permissions_none': 'No special permissions.',
  'me.permissions_show': 'Show all permissions',
  'me.sessions': 'Sessions',
  'me.logout': 'Sign out',
  'me.logout_all': 'Sign out of all devices',
  'me.pending_edit_note': 'While your account is pending you can only change your display name.',

  'onboarding.pending.title': 'Waiting for approval',
  'onboarding.pending.body':
    'Your request was sent to the class owner. Keep this page open: it will enter the classroom by itself once you are approved.',
  'onboarding.rejected.title': 'Registration not approved',
  'onboarding.rejected.body':
    'Your registration was not approved. If you think this is a mistake, please contact the classroom administrators.',
  'onboarding.suspended.title': 'Account suspended',
  'onboarding.suspended.body':
    'Your account is suspended for now. Please contact the classroom administrators.',
  'onboarding.reason': 'Reason given',

  'admin.accounts.title': 'Accounts',
  'admin.accounts.search': 'Search by name',
  'admin.accounts.filter_status': 'Status',
  'admin.accounts.filter_role': 'Role',
  'admin.accounts.all': 'All',
  'admin.accounts.apply': 'Apply filters',
  'admin.accounts.empty': 'No accounts match these filters.',
  'admin.accounts.more': 'Show more',
  'admin.accounts.col_name': 'Name',
  'admin.accounts.col_role': 'Role',
  'admin.accounts.col_status': 'Status',
  'admin.accounts.col_joined': 'Registered',
  'admin.accounts.open': 'Open',
  'admin.account.title': 'Account',
  'admin.account.reason': 'Reason (optional, shown to the member)',
  'admin.account.approve': 'Approve',
  'admin.account.reject': 'Do not approve',
  'admin.account.suspend': 'Suspend',
  'admin.account.reactivate': 'Reactivate',
  'admin.account.disable': 'Disable account',
  'admin.account.enable': 'Re-enable account',
  'admin.account.status_done': 'Account status updated.',
  'admin.account.confirm_suspend': 'Suspend this account? The person is signed out everywhere.',
  'admin.account.confirm_disable':
    'Disable this account? The person is signed out everywhere and cannot sign in.',
  'admin.account.confirm_reject': 'Do not approve this registration?',
  'admin.account.no_actions': 'You cannot change this account.',
  'admin.account.role_title': 'Role',
  'admin.account.role_to': 'New role',
  'admin.account.role_submit': 'Change role',
  'admin.account.role_done': 'Role updated.',
  'admin.account.permissions_title': 'Delegated permissions',
  'admin.account.permissions_note':
    'Only Admins receive delegated permissions. You can grant only permissions you hold yourself.',
  'admin.account.grant': 'Grant',
  'admin.account.revoke': 'Revoke',
  'admin.account.permission_done': 'Permission updated.',
  'admin.account.granted': 'Granted',
  'admin.account.not_granted': 'Not granted',
  'admin.account.back': 'Back to accounts',

  'ownership.title': 'Transfer ownership',
  'ownership.warning':
    'The new Owner receives full control and you become a Senior Admin. This can only be undone by the new Owner. You will be asked to sign in again if your last sign-in was more than 10 minutes ago.',
  'ownership.new_owner': 'New Owner (must be an approved Senior Admin)',
  'ownership.confirmation': 'Type TRANSFER OWNERSHIP to confirm',
  'ownership.submit': 'Transfer ownership',
  'ownership.done': 'Ownership was transferred.',
  'ownership.no_candidates':
    'There is no approved Senior Admin to receive ownership. Appoint one first.',

  'identity.error.owner_protected': 'The Owner account cannot be changed this way.',
  'identity.error.transition_not_allowed':
    'This account cannot move to that status from its current status.',
  'identity.error.email_taken': 'This email is already registered. Please sign in instead.',
  'identity.error.already_has_role': 'The account already has this role.',
  'identity.error.only_approved_appointed': 'Only approved accounts can be appointed.',
  'identity.error.admins_only_delegation': 'Permissions can only be delegated to Admins.',
  'identity.error.pending_profile_limit':
    'While your account is pending you can only change your display name.',
  'identity.error.new_owner_ineligible': 'The new Owner must be an approved Senior Admin.',
  'identity.error.invalid_credentials': 'Email or password is not correct.',
  'identity.error.email_not_confirmed':
    'Please confirm your email address first. Check your inbox.',
  'identity.error.link_expired': 'This link is invalid or has expired. Please request a new one.',
  'auth.reauth_required': 'Please sign in again to confirm it is you, then retry.',
  conflict: 'This conflicts with the current state. Refresh and try again.',
  'code.VALIDATION_FAILED': 'Some values are not valid.',
  'code.UNAUTHENTICATED': 'Please sign in to continue.',
  'code.FORBIDDEN': 'You are not allowed to do this.',
  'code.NOT_FOUND': 'Not found.',
  'code.CONFLICT': 'This conflicts with the current state. Refresh and try again.',
  'code.PRECONDITION_FAILED': 'This cannot be done right now.',
  'code.RATE_LIMITED': 'Too many attempts. Please wait and try again.',
  'code.OWNER_PROTECTED': 'The Owner account cannot be changed this way.',
  'code.REAUTH_REQUIRED': 'Please sign in again to confirm it is you, then retry.',
  'code.ACCOUNT_PENDING': 'Your account is waiting for approval.',
  'code.ACCOUNT_REJECTED': 'Your registration was not approved.',
  'code.ACCOUNT_SUSPENDED': 'Your account is suspended.',
  'code.ACCOUNT_DISABLED': 'Your account is disabled.',
  'code.ARCHIVE_READ_ONLY': 'This academic year is read-only.',
  'code.SERVICE_UNAVAILABLE': 'The service is temporarily unavailable.',
  'code.UPSTREAM_ERROR': 'The service is temporarily unavailable.',
  'code.INTERNAL': 'Something went wrong. Please try again.',
  'field.required': 'This field is required.',
  'form.working': 'Working…',
  'form.done': 'Done',
} as const;

export type IdentityMessageKey = keyof typeof en;

const my: Record<IdentityMessageKey, string> = {
  'role.owner': 'ပိုင်ရှင်',
  'role.senior_admin': 'အကြီးတန်း အက်ဒမင်',
  'role.admin': 'အက်ဒမင်',
  'role.member': 'အဖွဲ့ဝင်',
  'status.pending': 'အတည်ပြုချက် စောင့်ဆိုင်းနေသည်',
  'status.approved': 'အတည်ပြုပြီး',
  'status.rejected': 'အတည်မပြုပါ',
  'status.suspended': 'ယာယီရပ်ဆိုင်းထားသည်',
  'status.disabled': 'ပိတ်ထားသည်',

  'auth.email': 'အီးမေးလ်',
  'auth.password': 'စကားဝှက်',
  'auth.password_hint': 'အနည်းဆုံး ၁၀ လုံး',
  'auth.display_name': 'ပြသမည့်အမည်',
  'auth.login.title': 'ဝင်ရောက်ရန်',
  'auth.login.submit': 'ဝင်ရောက်မည်',
  'auth.login.remember': 'ဤစက်တွင် ကျွန်ုပ်ကို မှတ်ထားပါ',
  'auth.login.forgot': 'စကားဝှက် မေ့နေပါသလား။',
  'auth.login.create': 'အကောင့်အသစ် ဖွင့်ရန်',
  'auth.register.title': 'သင့်အကောင့်ကို ဖန်တီးပါ',
  'auth.register.submit': 'စာရင်းသွင်းမည်',
  'auth.register.have_account': 'စာရင်းသွင်းပြီးသားလား။ ဝင်ရောက်ပါ',
  'auth.register.note': 'အီးမေးလ်ကို အတည်ပြုပြီးနောက် အက်ဒမင်က သင့်အကောင့်ကို အတည်ပြုမှသာ စာသင်ခန်းထဲသို့ ဝင်ရောက်နိုင်ပါမည်။',
  'auth.check_email.title': 'သင့်အီးမေးလ်ကို စစ်ဆေးပါ',
  'auth.check_email.body':
    'ဤလိပ်စာကို အသုံးပြုနိုင်ပါက အတည်ပြုရန် လင့်ခ်တစ်ခု ပို့ထားပါသည်။ လင့်ခ်ကို ဖွင့်ပြီး အက်ဒမင်၏ အတည်ပြုချက်ကို စောင့်ပါ။',
  'auth.check_email.resend': 'လင့်ခ်ကို ထပ်ပို့ပါ',
  'auth.check_email.resent': 'ဤလိပ်စာကို အသုံးပြုနိုင်ပါက လင့်ခ်အသစ် ပို့ပေးထားပါသည်။',
  'auth.forgot.title': 'စကားဝှက် ပြန်လည်သတ်မှတ်ရန်',
  'auth.forgot.body': 'သင့်အီးမေးလ်လိပ်စာကို ထည့်ပါ။ အကောင့်ရှိပါက ပြန်လည်သတ်မှတ်ရန် လင့်ခ် ပို့ပေးပါမည်။',
  'auth.forgot.submit': 'ပြန်လည်သတ်မှတ်ရန် လင့်ခ် ပို့ပါ',
  'auth.forgot.sent': 'ဤလိပ်စာနှင့် အကောင့်ရှိပါက ပြန်လည်သတ်မှတ်ရန် လင့်ခ် ပို့ပေးထားပါသည်။',
  'auth.reset.title': 'စကားဝှက်အသစ် ရွေးပါ',
  'auth.reset.submit': 'စကားဝှက်အသစ် သိမ်းမည်',
  'auth.reset.done': 'သင့်စကားဝှက်ကို ပြောင်းပြီးပါပြီ။ ဝင်ရောက်ပါ။',
  'auth.link_invalid': 'ဤလင့်ခ်သည် မမှန်ကန်ပါ သို့မဟုတ် သက်တမ်းကုန်သွားပြီ။ အသစ်ထပ်တောင်းပါ။',
  'auth.back_to_login': 'ဝင်ရောက်ရန် စာမျက်နှာသို့ ပြန်သွားရန်',
  'auth.signing_in': 'ဝင်ရောက်နေသည်…',

  'me.title': 'ကျွန်ုပ်၏ အကောင့်',
  'me.display_name': 'ပြသမည့်အမည်',
  'me.role': 'အဆင့်အတန်း',
  'me.status': 'အကောင့် အခြေအနေ',
  'me.language': 'ဘာသာစကား',
  'me.theme': 'အသွင်အပြင်',
  'me.save': 'ပြောင်းလဲမှုများ သိမ်းမည်',
  'me.saved': 'သင့်ပြောင်းလဲမှုများကို သိမ်းပြီးပါပြီ။',
  'me.permissions': 'သင့်ခွင့်ပြုချက်များ',
  'me.permissions_none': 'အထူးခွင့်ပြုချက် မရှိပါ။',
  'me.permissions_show': 'ခွင့်ပြုချက်အားလုံး ကြည့်ရန်',
  'me.sessions': 'ဝင်ရောက်မှုများ',
  'me.logout': 'ထွက်မည်',
  'me.logout_all': 'စက်အားလုံးမှ ထွက်မည်',
  'me.pending_edit_note': 'သင့်အကောင့် အတည်ပြုချက် စောင့်နေစဉ် ပြသမည့်အမည်ကိုသာ ပြောင်းနိုင်ပါသည်။',

  'onboarding.pending.title': 'အတည်ပြုချက် စောင့်ဆိုင်းနေသည်',
  'onboarding.pending.body':
    'သင့်တောင်းဆိုမှုကို Owner ထံ ပို့ပြီးပါပြီ။ ဤစာမျက်နှာကို ဖွင့်ထားပါ။ အတည်ပြုပြီးသည်နှင့် စာသင်ခန်းထဲသို့ အလိုအလျောက် ဝင်ပါမည်။',
  'onboarding.rejected.title': 'စာရင်းသွင်းမှုကို အတည်မပြုပါ',
  'onboarding.rejected.body':
    'သင့်စာရင်းသွင်းမှုကို အတည်မပြုခဲ့ပါ။ မှားယွင်းမှုဖြစ်သည်ဟု ယူဆပါက စာသင်ခန်း အက်ဒမင်များကို ဆက်သွယ်ပါ။',
  'onboarding.suspended.title': 'အကောင့်ကို ယာယီရပ်ဆိုင်းထားသည်',
  'onboarding.suspended.body': 'သင့်အကောင့်ကို လောလောဆယ် ယာယီရပ်ဆိုင်းထားပါသည်။ စာသင်ခန်း အက်ဒမင်များကို ဆက်သွယ်ပါ။',
  'onboarding.reason': 'ပေးထားသော အကြောင်းပြချက်',

  'admin.accounts.title': 'အကောင့်များ',
  'admin.accounts.search': 'အမည်ဖြင့် ရှာရန်',
  'admin.accounts.filter_status': 'အခြေအနေ',
  'admin.accounts.filter_role': 'အဆင့်အတန်း',
  'admin.accounts.all': 'အားလုံး',
  'admin.accounts.apply': 'စစ်ထုတ်မည်',
  'admin.accounts.empty': 'ဤစစ်ထုတ်မှုနှင့် ကိုက်ညီသော အကောင့် မရှိပါ။',
  'admin.accounts.more': 'ထပ်ပြရန်',
  'admin.accounts.col_name': 'အမည်',
  'admin.accounts.col_role': 'အဆင့်အတန်း',
  'admin.accounts.col_status': 'အခြေအနေ',
  'admin.accounts.col_joined': 'စာရင်းသွင်းသည့်ရက်',
  'admin.accounts.open': 'ဖွင့်ကြည့်ရန်',
  'admin.account.title': 'အကောင့်',
  'admin.account.reason': 'အကြောင်းပြချက် (မဖြည့်လည်းရ၊ အဖွဲ့ဝင်ကို ပြသပါမည်)',
  'admin.account.approve': 'အတည်ပြုမည်',
  'admin.account.reject': 'အတည်မပြုပါ',
  'admin.account.suspend': 'ယာယီရပ်ဆိုင်းမည်',
  'admin.account.reactivate': 'ပြန်လည်ဖွင့်မည်',
  'admin.account.disable': 'အကောင့်ကို ပိတ်မည်',
  'admin.account.enable': 'အကောင့်ကို ပြန်ဖွင့်မည်',
  'admin.account.status_done': 'အကောင့်အခြေအနေကို ပြောင်းပြီးပါပြီ။',
  'admin.account.confirm_suspend': 'ဤအကောင့်ကို ယာယီရပ်ဆိုင်းမလား။ ထိုသူသည် စက်အားလုံးမှ ထွက်သွားပါမည်။',
  'admin.account.confirm_disable': 'ဤအကောင့်ကို ပိတ်မလား။ ထိုသူသည် စက်အားလုံးမှ ထွက်သွားပြီး ဝင်ရောက်၍ မရတော့ပါ။',
  'admin.account.confirm_reject': 'ဤစာရင်းသွင်းမှုကို အတည်မပြုဘဲ ပယ်မလား။',
  'admin.account.no_actions': 'ဤအကောင့်ကို ပြောင်းလဲခွင့် မရှိပါ။',
  'admin.account.role_title': 'အဆင့်အတန်း',
  'admin.account.role_to': 'အဆင့်အတန်းအသစ်',
  'admin.account.role_submit': 'အဆင့်အတန်း ပြောင်းမည်',
  'admin.account.role_done': 'အဆင့်အတန်းကို ပြောင်းပြီးပါပြီ။',
  'admin.account.permissions_title': 'လွှဲအပ်ထားသော ခွင့်ပြုချက်များ',
  'admin.account.permissions_note':
    'အက်ဒမင်များကိုသာ ခွင့်ပြုချက် လွှဲအပ်နိုင်ပါသည်။ ကိုယ်တိုင်ရထားသော ခွင့်ပြုချက်များကိုသာ ပေးနိုင်ပါသည်။',
  'admin.account.grant': 'ပေးမည်',
  'admin.account.revoke': 'ပြန်ရုပ်သိမ်းမည်',
  'admin.account.permission_done': 'ခွင့်ပြုချက်ကို ပြောင်းပြီးပါပြီ။',
  'admin.account.granted': 'ပေးထားသည်',
  'admin.account.not_granted': 'မပေးထားပါ',
  'admin.account.back': 'အကောင့်များသို့ ပြန်သွားရန်',

  'ownership.title': 'ပိုင်ရှင်အဖြစ် လွှဲပြောင်းရန်',
  'ownership.warning':
    'ပိုင်ရှင်အသစ်သည် အပြည့်အဝ ထိန်းချုပ်ခွင့် ရရှိပြီး သင်သည် အကြီးတန်း အက်ဒမင် ဖြစ်သွားပါမည်။ ပြန်ပြောင်းလိုပါက ပိုင်ရှင်အသစ်သာ လုပ်နိုင်ပါသည်။ နောက်ဆုံး ဝင်ရောက်ခဲ့သည်မှာ ၁၀ မိနစ်ထက် ပိုပါက ထပ်မံဝင်ရောက်ရန် တောင်းဆိုပါမည်။',
  'ownership.new_owner': 'ပိုင်ရှင်အသစ် (အတည်ပြုပြီး အကြီးတန်း အက်ဒမင် ဖြစ်ရမည်)',
  'ownership.confirmation': 'အတည်ပြုရန် TRANSFER OWNERSHIP ဟု ရိုက်ထည့်ပါ',
  'ownership.submit': 'ပိုင်ရှင်အဖြစ် လွှဲပြောင်းမည်',
  'ownership.done': 'ပိုင်ရှင်အဖြစ် လွှဲပြောင်းပြီးပါပြီ။',
  'ownership.no_candidates': 'လွှဲပြောင်းပေးနိုင်မည့် အတည်ပြုပြီး အကြီးတန်း အက်ဒမင် မရှိပါ။ ဦးစွာ တစ်ဦးကို ခန့်အပ်ပါ။',

  'identity.error.owner_protected': 'ပိုင်ရှင်၏ အကောင့်ကို ဤနည်းဖြင့် ပြောင်း၍ မရပါ။',
  'identity.error.transition_not_allowed': 'လက်ရှိအခြေအနေမှ ထိုအခြေအနေသို့ ဤအကောင့်ကို ပြောင်း၍ မရပါ။',
  'identity.error.email_taken': 'ဤအီးမေးလ်ဖြင့် အကောင့်ရှိပြီးသားဖြစ်သည်။ အကောင့်ဝင်ပါ။',
  'identity.error.already_has_role': 'ဤအကောင့်တွင် ဤအဆင့်အတန်း ရှိပြီးသားဖြစ်သည်။',
  'identity.error.only_approved_appointed': 'အတည်ပြုပြီးသော အကောင့်များကိုသာ ခန့်အပ်နိုင်ပါသည်။',
  'identity.error.admins_only_delegation': 'ခွင့်ပြုချက်များကို အက်ဒမင်များအား သာ လွှဲအပ်နိုင်ပါသည်။',
  'identity.error.pending_profile_limit': 'သင့်အကောင့် အတည်ပြုချက် စောင့်နေစဉ် ပြသမည့်အမည်ကိုသာ ပြောင်းနိုင်ပါသည်။',
  'identity.error.new_owner_ineligible': 'ပိုင်ရှင်အသစ်သည် အတည်ပြုပြီး အကြီးတန်း အက်ဒမင် ဖြစ်ရမည်။',
  'identity.error.invalid_credentials': 'အီးမေးလ် သို့မဟုတ် စကားဝှက် မမှန်ပါ။',
  'identity.error.email_not_confirmed': 'ဦးစွာ သင့်အီးမေးလ်လိပ်စာကို အတည်ပြုပါ။ သင့်စာဝင်ပုံးကို စစ်ဆေးပါ။',
  'identity.error.link_expired': 'ဤလင့်ခ်သည် မမှန်ကန်ပါ သို့မဟုတ် သက်တမ်းကုန်သွားပြီ။ အသစ်ထပ်တောင်းပါ။',
  'auth.reauth_required': 'သင်ကိုယ်တိုင်ဖြစ်ကြောင်း အတည်ပြုရန် ထပ်မံဝင်ရောက်ပြီး ပြန်ကြိုးစားပါ။',
  conflict: 'လက်ရှိအခြေအနေနှင့် ဆန့်ကျင်နေပါသည်။ စာမျက်နှာကို ပြန်ဖွင့်ပြီး ထပ်ကြိုးစားပါ။',
  'code.VALIDATION_FAILED': 'ထည့်သွင်းသော တန်ဖိုးအချို့ မမှန်ကန်ပါ။',
  'code.UNAUTHENTICATED': 'ဆက်လက်ရန် ဝင်ရောက်ပါ။',
  'code.FORBIDDEN': 'ပြုလုပ်ခွင့် မရှိပါ။',
  'code.NOT_FOUND': 'ရှာမတွေ့ပါ။',
  'code.CONFLICT': 'လက်ရှိအခြေအနေနှင့် ဆန့်ကျင်နေပါသည်။ စာမျက်နှာကို ပြန်ဖွင့်ပြီး ထပ်ကြိုးစားပါ။',
  'code.PRECONDITION_FAILED': 'ယခု ပြုလုပ်၍ မရနိုင်သေးပါ။',
  'code.RATE_LIMITED': 'ကြိုးစားမှု များလွန်းပါသည်။ ခဏစောင့်ပြီး ထပ်ကြိုးစားပါ။',
  'code.OWNER_PROTECTED': 'ပိုင်ရှင်၏ အကောင့်ကို ဤနည်းဖြင့် ပြောင်း၍ မရပါ။',
  'code.REAUTH_REQUIRED': 'သင်ကိုယ်တိုင်ဖြစ်ကြောင်း အတည်ပြုရန် ထပ်မံဝင်ရောက်ပြီး ပြန်ကြိုးစားပါ။',
  'code.ACCOUNT_PENDING': 'သင့်အကောင့်သည် အတည်ပြုချက်ကို စောင့်ဆိုင်းနေသည်။',
  'code.ACCOUNT_REJECTED': 'သင့်စာရင်းသွင်းမှုကို အတည်မပြုခဲ့ပါ။',
  'code.ACCOUNT_SUSPENDED': 'သင့်အကောင့်ကို ယာယီရပ်ဆိုင်းထားသည်။',
  'code.ACCOUNT_DISABLED': 'သင့်အကောင့်ကို ပိတ်ထားသည်။',
  'code.ARCHIVE_READ_ONLY': 'ဤပညာသင်နှစ်သည် ဖတ်ရန်သာ ဖြစ်သည်။',
  'code.SERVICE_UNAVAILABLE': 'ဝန်ဆောင်မှုကို ယာယီ အသုံးမပြုနိုင်ပါ။',
  'code.UPSTREAM_ERROR': 'ဝန်ဆောင်မှုကို ယာယီ အသုံးမပြုနိုင်ပါ။',
  'code.INTERNAL': 'တစ်ခုခု မှားယွင်းသွားပါသည်။ ထပ်မံကြိုးစားပါ။',
  'field.required': 'ဤအကွက်ကို ဖြည့်ရန် လိုအပ်သည်။',
  'form.working': 'လုပ်ဆောင်နေသည်…',
  'form.done': 'ပြီးပါပြီ',
};

const catalogs: Record<Locale, Readonly<Record<string, string>>> = { en, my };

export type IdentityKey = IdentityMessageKey | MessageKey;
export type IdentityTranslator = (
  key: IdentityKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

/** Module catalog first, then the shared one (which itself falls back to English). */
export function createIdentityT(locale: Locale): IdentityTranslator {
  const shared = createTranslator(locale);
  return (key, vars) => {
    const own = catalogs[locale][key] ?? catalogs.en[key];
    if (own === undefined) return shared(key as MessageKey, vars);
    return vars === undefined
      ? own
      : own.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}

/**
 * Message key to show for an AppError. Our own keys and shared keys pass through; anything else (for example the
 * English text a database function returned) is replaced by a stable per-code message — raw DB text is never shown.
 */
export function errorMessageKey(error: { code: string; message: string }): IdentityKey {
  if (error.message in en || hasMessage('en', error.message)) return error.message as IdentityKey;
  const byCode = `code.${error.code}`;
  return (byCode in en ? byCode : 'code.INTERNAL') as IdentityKey;
}

export const IDENTITY_MESSAGE_KEYS = Object.keys(en) as IdentityMessageKey[];
export const identityCatalog = (locale: Locale): Readonly<Record<string, string>> =>
  catalogs[locale];
