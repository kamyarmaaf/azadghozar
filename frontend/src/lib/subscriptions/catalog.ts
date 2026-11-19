export type PlanId = 'free' | 'gallery' | 'gallery_pro' | 'agency';
export type PlanTerm = 3 | 6 | 12;

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  description: string;
  prices: Record<PlanTerm, number>;
  highlights: string[];
  cta: string;
  badge?: string;
}

export const planTerms: PlanTerm[] = [3, 6, 12];

export const subscriptionPlans: SubscriptionPlan[] = [
  {
    id: 'free', name: 'شروع رایگان فروش خودرو',
    description: 'برای فروش خودروی شخصی، بدون پرداخت هزینه شروع کنید.',
    prices: { 3: 0, 6: 0, 12: 0 },
    highlights: ['ثبت آگهی خودرو برای بررسی', 'نمایش آگهی تأییدشده در صفحه خرید خودرو'],
    cta: 'شروع رایگان',
  },
  {
    id: 'gallery', name: 'اتوگالری؛ شروع حرفه‌ای فروش',
    description: 'پنل اختصاصی برای مدیریت آگهی‌ها، تماس‌ها و اطلاعات گالری شما.',
    prices: { 3: 8_000_000, 6: 15_000_000, 12: 29_000_000 },
    highlights: ['پنل فعلی اتوگالری', 'صفحه عمومی و اطلاعات گالری', 'مدیریت آگهی‌ها و تصاویر'],
    cta: 'اطلاعات پکیج اتوگالری',
  },
  {
    id: 'gallery_pro', name: 'اتوگالری حرفه‌ای؛ فروش هوشمندتر',
    description: 'برای گالری‌هایی که به آگهی‌های بیشتر و ابزارهای هوشمند نیاز دارند.',
    prices: { 3: 12_000_000, 6: 21_000_000, 12: 45_000_000 },
    badge: 'پیشنهاد ویژه',
    highlights: ['پلن پیشنهادی برای فروش حرفه‌ای گالری‌ها'],
    cta: 'اطلاعات پکیج حرفه‌ای',
  },
  {
    id: 'agency', name: 'نمایندگی آزادگذر؛ بالاترین سطح همکاری',
    description: 'برای مجموعه‌هایی که برای همکاری در شبکه نمایندگی درخواست می‌دهند.',
    prices: { 3: 15_000_000, 6: 26_000_000, 12: 55_000_000 },
    badge: 'کامل‌ترین پکیج',
    highlights: ['پروفایل و شبکه نمایندگی پس از تأیید مدیر'],
    cta: 'درخواست نمایندگی آزادگذر',
  },
];

