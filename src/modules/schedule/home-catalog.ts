/** Module-local text for the Home tags. Burmese is a first draft that needs native review. */
export const HOME_EN = {
  'home.title': 'Home',
  'home.schedule': 'Upcoming schedule',
  'home.announcements': 'Announcements',
  'home.scheduleEmpty': 'Nothing is scheduled in the next 30 days.',
  'home.announcementsEmpty': 'No announcements.',
  'home.announcementsError': 'Announcements could not be loaded.',
  'home.scheduleError': 'The schedule could not be loaded.',
  'home.allDay': 'All day',
  'home.posted': 'Posted {when}',
  'home.expand': 'Show details',
  'home.collapse': 'Hide details',
  'home.noDetails': 'No further details.',
  'home.vis.class': 'Whole class',
  'home.vis.subject': 'Subject',
  'home.vis.invited': 'Invited people',
  'home.openCalendar': 'Open calendar',
} as const;

export type HomeTextKey = keyof typeof HOME_EN;

export const HOME_MY: Readonly<Record<HomeTextKey, string>> = {
  'home.title': 'ပင်မစာမျက်နှာ',
  'home.schedule': 'လာမည့် အချိန်ဇယား',
  'home.announcements': 'ကြေညာချက်များ',
  'home.scheduleEmpty': 'လာမည့် ၃၀ ရက်အတွင်း စီစဉ်ထားခြင်း မရှိပါ။',
  'home.announcementsEmpty': 'ကြေညာချက် မရှိပါ။',
  'home.announcementsError': 'ကြေညာချက်များကို မဖွင့်နိုင်ပါ။',
  'home.scheduleError': 'အချိန်ဇယားကို မဖွင့်နိုင်ပါ။',
  'home.allDay': 'တစ်နေကုန်',
  'home.posted': '{when} တွင် ကြေညာသည်',
  'home.expand': 'အသေးစိတ် ကြည့်မည်',
  'home.collapse': 'အသေးစိတ် ဖျောက်မည်',
  'home.noDetails': 'ထပ်မံ အသေးစိတ် မရှိပါ။',
  'home.vis.class': 'အတန်းတစ်ခုလုံး',
  'home.vis.subject': 'ဘာသာရပ်',
  'home.vis.invited': 'ဖိတ်ထားသူများ',
  'home.openCalendar': 'ပြက္ခဒိန် ဖွင့်မည်',
};

export type HomeText = (key: HomeTextKey, vars?: Record<string, string | number>) => string;

export function makeHomeText(locale: 'en' | 'my'): HomeText {
  const catalog: Readonly<Record<HomeTextKey, string>> = locale === 'my' ? HOME_MY : HOME_EN;
  return (key, vars) => {
    const template = catalog[key] ?? HOME_EN[key];
    return vars === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
  };
}
