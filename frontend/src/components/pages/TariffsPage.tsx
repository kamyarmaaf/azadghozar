'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { activateFreePlan, getFreePlan, type FreePlan } from '@/lib/subscriptions/free-plan';
import { useAuth } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Building2, Check, Crown, Shield, Star } from 'lucide-react';
import { useNavigation } from '@/stores/navigation';
import { Card } from '@/components/ui/card';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { cn, toPersianNumber } from '@/lib/utils';
import { planTerms, subscriptionPlans, type PlanId, type PlanTerm } from '@/lib/subscriptions/catalog';

const themes: Record<PlanId, { main: string; lower: string; text: string; muted: string; button: string }> = {
  free: { main: 'border-[#E2D2BC] bg-[#F3E8D7]', lower: 'border-[#D8C09E] bg-[#DFC7A5]', text: 'text-[#183B56]', muted: 'text-[#6F655A]', button: 'bg-white text-[#183B56]' },
  gallery: { main: 'border-[#696969] bg-[#777777]', lower: 'border-[#575757] bg-[#5F5F5F]', text: 'text-white', muted: 'text-white/80', button: 'bg-white text-[#4E4E4E]' },
  gallery_pro: { main: 'border-[#765337] bg-[#87603E]', lower: 'border-[#63442D] bg-[#6F4C30]', text: 'text-white', muted: 'text-white/80', button: 'bg-[#F3E8D7] text-[#674429]' },
  agency: { main: 'border-[#123149] bg-[#183B56]', lower: 'border-[#0B263A] bg-[#102D43]', text: 'text-white', muted: 'text-white/80', button: 'bg-[#C8A06A] text-[#183B56]' },
};

const icons = { free: Star, gallery: Building2, gallery_pro: Crown, agency: Shield };

const faqItems = [
  { q: 'پلن رایگان چگونه فعال می‌شود؟', a: 'پس از ورود، «فعال‌سازی رایگان یک‌ماهه» را انتخاب کنید. این پلن برای ۳۰ روز و یک آگهی فعال می‌شود و بوست یا پین رایگان ندارد. پس از پایان دوره می‌توانید دوباره آن را فعال کنید.' },
  { q: 'خرید پلن‌های پولی چگونه انجام می‌شود؟', a: 'مدت ۳، ۶ یا ۱۲ماهه را انتخاب کنید؛ قیمت کامل همان دوره روی کارت نمایش داده می‌شود. مالک کسب‌وکار تأییدشده، خرید را از بخش اشتراک پنل تأیید می‌کند و مبلغ از موجودی قابل‌مصرف کیف پول او کسر می‌شود. خرید پلن نمایندگی به تأیید مدیر نیاز دارد.' },
  { q: 'اگر موجودی کیف پول کافی نباشد چه می‌شود؟', a: 'خرید انجام نمی‌شود و کسری موجودی نمایش داده می‌شود. با دکمه «شارژ کسری یا مبلغ دلخواه» به کیف پول بروید و پس از شارژ، خرید را دوباره تأیید کنید. شارژ کیف پول فعلاً در محیط آزمایشی انجام می‌شود.' },
  { q: 'چه دوره‌هایی قابل انتخاب‌اند؟', a: 'پلن رایگان ۳۰روزه است. پلن‌های پولی در دوره‌های ۳، ۶ و ۱۲ماهه، به‌ترتیب ۹۰، ۱۸۰ و ۳۶۰ روز فعال می‌شوند. سهمیه آگهی، بوست و پین هر ۳۰ روز از شروع اشتراک تازه می‌شود؛ انتخاب دوره طولانی‌تر سهمیه ماهانه را تغییر نمی‌دهد.' },
  { q: 'سهمیه آگهی ماهانه چگونه محاسبه می‌شود؟', a: 'در اشتراک پولی، هر ماه یک دوره ۳۰روزه از زمان شروع اشتراک است و سهمیه بین اعضای مجاز همان کسب‌وکار مشترک است. با ثبت آگهی برای بررسی، سهمیه رزرو و هنگام انتشار مصرف می‌شود؛ ردشدن آگهی پیش از انتشار، رزرو آن را آزاد می‌کند. حذف آگهی منتشرشده، اعتبار مصرف‌شده را برنمی‌گرداند.' },
  { q: 'آگهی‌های هدیه چه تفاوتی با سهمیه اصلی دارند؟', a: 'آگهی‌های هدیه در هر دوره ۳۰روزه به سهمیه همان دوره اضافه می‌شوند: عادی ۱۵ + ۳، حرفه‌ای ۲۰ + ۵ و نمایندگی ۲۸ + ۱۰ آگهی.' },
  { q: 'اگر سهمیه آگهی تمام شود چه کاری می‌توانم انجام دهم؟', a: 'می‌توانید تا دوره بعد صبر کنید. مالک کسب‌وکار دارای اشتراک پولی فعال نیز می‌تواند از بخش اشتراک پنل، بسته ۵ اعتبار اضافه را با ۳٬۰۰۰٬۰۰۰ تومان از کیف پول بخرد. این بسته برای پلن رایگان فعال نیست.' },
  { q: 'بسته پنج اعتبار آگهی چگونه استفاده می‌شود؟', a: 'هر اعتبار برای یک آگهی اضافه است و فقط تا پایان دوره ۳۰روزه جاری اشتراک اعتبار دارد؛ نه ۳۰ روز از زمان خرید بسته. اعتبار باقی‌مانده به دوره بعد منتقل نمی‌شود و بسته، مدت اشتراک را تمدید نمی‌کند.' },
  { q: 'بوست آگهی چیست و چند بار قابل استفاده است؟', a: 'بوست با تأیید شما آگهی فعال را به بالای فهرست منتقل می‌کند و مدت نمایش آن را تمدید نمی‌کند. سقف هر دوره ۳۰روزه برای عادی ۳، حرفه‌ای ۶ و نمایندگی ۱۵ بار است. پیشنهاد بوست پس از ۱۵ روز، خودکار سهمیه مصرف نمی‌کند.' },
  { q: 'پین ۲۴ ساعته چه تفاوتی با بوست دارد؟', a: 'پین، آگهی فعال را حداکثر ۲۴ ساعت و تا پیش از انقضای آن در جایگاه پین‌شده نگه می‌دارد. فقط پلن نمایندگی تا ۱۰ پین در هر دوره ۳۰روزه دارد و فعال‌سازی با تأیید شما انجام می‌شود.' },
  { q: 'نشان گالری معتبر چگونه فعال می‌شود؟', a: 'مدیر پس از بررسی و تأیید مدارک گالری، نشان را فعال می‌کند. خرید اشتراک به‌تنهایی نشان تأیید نمی‌دهد.' },
  { q: 'عنوان نمایندگی چگونه فعال می‌شود؟', a: 'درخواست بررسی نمایندگی را از بخش اشتراک پنل کسب‌وکار ثبت کنید و اطلاعات و مدارک خواسته‌شده در پنل را تکمیل کنید. ثبت درخواست مبلغی کسر نمی‌کند. عنوان و نشان نمایندگی فقط پس از بررسی و تأیید مدیر فعال می‌شوند؛ خرید اشتراک جایگزین تأیید مدارک نیست.' },
  { q: 'اگر اشتراک تمام شود آگهی‌ها و اطلاعات گالری حذف می‌شوند؟', a: 'خیر؛ اطلاعات و آگهی‌های قبلی حذف نمی‌شوند. هر آگهی تا زمان انقضای خودش، حداکثر ۳۰ روز پس از انتشار، نمایش داده می‌شود. برای استفاده دوباره از سهمیه و امکانات اشتراک، پس از پایان دوره پلن جدید بخرید؛ پلن رایگان نیز طبق سهمیه خودش قابل فعال‌سازی است.' },
  { q: 'آیا می‌توان پلن را قبل از پایان دوره ارتقا یا تغییر داد؟', a: 'بله؛ سطح بالاتر یا مدت طولانی‌تر را بدون کاهش سطح یا مدت انتخاب کنید. با تأیید جایگزینی، قیمت کامل پلن جدید دریافت می‌شود و دوره جدید از همان لحظه شروع می‌شود. پلن قبلی پایان می‌یابد و مبلغ، زمان یا سهمیه استفاده‌نشده آن برگشت یا انتقال ندارد؛ مابه‌التفاوت محاسبه نمی‌شود. خرید مجدد همان پلن و کاهش سطح یا مدت تا پایان دوره فعال مجاز نیست.' },
  { q: 'آیا اعتبار، بوست و پین استفاده‌نشده به ماه بعد منتقل می‌شوند؟', a: 'خیر؛ سهمیه آگهی اصلی و هدیه، اعتبار اضافه خریداری‌شده، بوست و پین استفاده‌نشده به دوره بعد منتقل نمی‌شوند. در آغاز هر دوره ۳۰روزه، سهمیه همان پلن از نو تخصیص می‌یابد.' },
];

export function TariffsPage() {
  const { navigateTo } = useNavigation();
  const [term, setTerm] = useState<PlanTerm>(3);
  const user = useAuth((state) => state.currentUser);
  const [expanded, setExpanded] = useState<PlanId | null>(null);
  const [selected, setSelected] = useState<PlanId | null>(null);
  const plan = selected ? subscriptionPlans.find((item) => item.id === selected) : null;
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState('');
  const [freePlan, setFreePlan] = useState<FreePlan | null>(null);
  const freePlanUserId = user?.id;
  if (useInputsChanged([freePlanUserId])) {
      setFreePlan(null);
  }
  useEffect(() => {
    const controller = new AbortController();

    if (freePlanUserId) getFreePlan(controller.signal).then(setFreePlan).catch(() => {});
    return () => controller.abort();
  }, [freePlanUserId]);
  async function startFreePlan() {
    if (!user) { navigateTo('login', { returnTo: 'tariffs' }); return; }
    if (activating) return;
    setActivating(true); setActivationError('');
    try { const activated = await activateFreePlan(); setFreePlan(activated); navigateTo('sell'); }
    catch (error) { setActivationError(error instanceof Error ? error.message : 'فعال‌سازی انجام نشد. دوباره تلاش کنید.'); }
    finally { setActivating(false); }
  }

  return <div className="min-h-screen bg-[#FAF9F6] text-[#183B56]" dir="rtl">
    <section className="relative overflow-hidden border-b border-[#E5DFD5] bg-[#F7F5F0] text-[#183B56]">
      <div className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 md:px-8 xl:px-10 py-10 sm:py-12 lg:py-16">
        <Breadcrumb className="mb-6"><BreadcrumbList><BreadcrumbItem><BreadcrumbLink onClick={() => navigateTo('home')} className="cursor-pointer">خانه</BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator /><BreadcrumbItem><BreadcrumbPage>تعرفه‌ها</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb>
        <div className="mx-auto max-w-2xl text-center"><div className="mb-5 inline-flex size-16 items-center justify-center rounded-2xl bg-[#C8A06A]/20"><Shield className="size-8 text-[#C8A06A]" /></div><h1 className="mb-3 text-3xl font-extrabold md:text-4xl">تعرفه و پلن‌ها</h1><p className="text-sm leading-7 text-[#6F716F] md:text-base">اشتراک مناسب فروش شخصی، اتوگالری یا همکاری نمایندگی را انتخاب کنید.</p></div>
      </div>
    </section>

    <section className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 md:px-8 xl:px-10 relative z-20 -mt-8">
      {freePlan?.active && <p className="my-4 text-center text-sm text-[#183B56]">{freePlan.plan === "gallery" ? "پلن اتوگالری فعال است" : "پلن رایگان فعال است"} · سهمیه باقی‌مانده: {toPersianNumber(freePlan.remaining)} · پایان دوره: {freePlan.ends_at ? new Date(freePlan.ends_at).toLocaleDateString("fa-IR") : ""}</p>}
      {activationError && <p role="alert" className="my-4 text-center text-red-700">{activationError}</p>}
      <div className="mb-8 flex justify-center"><div role="group" aria-label="مدت اشتراک" className="flex rounded-2xl border border-[#D8CFC3] bg-white p-1 shadow-sm">{planTerms.map((value) => <button key={value} type="button" aria-pressed={term === value} onClick={() => setTerm(value)} className={cn('rounded-xl px-4 py-2 text-sm font-semibold transition-colors sm:px-6', term === value ? 'bg-[#183B56] text-white' : 'text-[#183B56] hover:bg-[#F3E8D7]')}>{toPersianNumber(value)} ماهه</button>)}</div></div>
      <div className="mb-10 grid grid-cols-1 items-stretch gap-5 sm:mb-12 md:grid-cols-2 lg:mb-16 xl:grid-cols-4 xl:gap-4">
        {subscriptionPlans.map((item) => { const theme = themes[item.id]; const Icon = icons[item.id]; return <div key={item.id} className="relative flex h-full min-w-0 flex-col pb-[68px]">
          <div className={cn('absolute inset-x-0 bottom-0 z-0 flex h-[104px] items-end rounded-[22px] border p-3 pt-10', theme.lower)}><button type="button" onClick={() => item.id === 'free' ? void startFreePlan() : item.id === 'agency' && user?.businessAccess?.kind === 'agency' ? navigateTo('agency-dashboard', { tab: 'subscription', term }) : ['gallery', 'gallery_pro'].includes(item.id) && user?.businessAccess?.kind === 'gallery' ? navigateTo('gallery-dashboard', { tab: 'subscription', tier: item.id === 'gallery_pro' ? 'pro' : 'standard', term }) : setSelected(item.id)} className={cn('h-11 w-full rounded-xl text-xs font-bold transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2', theme.button)} disabled={item.id === "free" && activating}>{item.id === "free" ? (activating ? "در حال فعال‌سازی…" : freePlan?.active ? "پلن فعال · ثبت آگهی" : "فعال‌سازی رایگان یک‌ماهه") : item.cta}</button></div>
          <article className={cn('relative z-10 flex min-h-[490px] flex-1 flex-col overflow-hidden rounded-[22px] border shadow-[0_16px_32px_rgba(31,35,40,0.16)]', theme.main, theme.text)}>
            <div className="p-5 pb-4"><div className="mb-5 flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-current/20"><Icon className="size-5" /></span><div className="min-w-0"><h2 className={cn('text-base font-extrabold leading-6', theme.text)}>{item.name}</h2><p className={cn('mt-1 text-xs leading-5', theme.muted)}>{item.description}</p></div></div>{item.badge && <span className="mb-3 inline-block rounded-full border border-current/20 px-2 py-1 text-[10px] font-bold">{item.badge}</span>}<div className="border-t border-current/15 pt-4"><p className={cn('text-2xl font-black', theme.text)}>{item.prices[term] === 0 ? 'رایگان' : `${toPersianNumber(item.prices[term].toLocaleString('en-US'))} تومان`}</p><p className={cn('mt-1 text-xs', theme.muted)}>{item.id === 'free' ? 'فعال‌سازی رایگان برای ۳۰ روز · ۱ آگهی' : `برای ${toPersianNumber(term)} ماه`}</p></div></div>
            <div className="mx-5 border-t border-current/15" /><div className="flex-1 space-y-2 px-5 py-4 text-xs leading-5"><p className="font-bold">{toPersianNumber(item.monthlyListings)} آگهی ماهانه{item.giftListings > 0 ? ` + ${toPersianNumber(item.giftListings)} آگهی هدیه` : ''}</p><p>{item.monthlyBoosts ? `${toPersianNumber(item.monthlyBoosts)} بوست ماهانه` : 'بدون بوست رایگان'}{item.monthlyPins ? ` · ${toPersianNumber(item.monthlyPins)} پین ماهانه` : ''}</p>{item.highlights.map((text) => <p key={text} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0" />{text}</p>)}</div>
            <div className="px-5 pb-4"><button type="button" aria-expanded={expanded === item.id} onClick={() => setExpanded(expanded === item.id ? null : item.id)} className="text-xs font-bold underline underline-offset-4">{expanded === item.id ? 'بستن امکانات' : 'مشاهده تمام امکانات'}</button>{expanded === item.id && <ul className="mt-3 space-y-2 border-t border-current/15 pt-3 text-xs leading-5">{item.details.map((text) => <li key={text}>• {text}</li>)}</ul>}</div>
          </article>
        </div>; })}
      </div>
      <p className="mb-6 text-center text-xs leading-6 text-[#6F655A]">پلن‌های عادی، حرفه‌ای و نمایندگی در دوره‌های ۳، ۶ و ۱۲ماهه از کیف پول قابل خریدند؛ نمایندگی به تأیید مدیر نیاز دارد. جایگزینی با پلن بالاتر با پرداخت کامل، بدون بازگشت اعتبار پلن قبلی انجام می‌شود.</p>
    </section>

    <section className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 md:px-8 xl:px-10 py-10 sm:py-12 lg:py-16"><div className="mb-10 text-center"><h2 className="mb-2 text-2xl font-extrabold md:text-3xl">سؤالات متداول تعرفه‌ها</h2><p className="text-sm text-muted-foreground">پاسخ پرسش‌های رایج درباره اشتراک‌ها</p></div><div className="mx-auto max-w-3xl"><Card className="overflow-hidden py-0 shadow-sm"><Accordion type="single" collapsible className="w-full">{faqItems.map((item, i) => <AccordionItem key={item.q} value={`faq-${i}`}><AccordionTrigger className="px-6 text-right font-semibold hover:no-underline">{item.q}</AccordionTrigger><AccordionContent className="px-6 leading-7 text-muted-foreground">{item.a}</AccordionContent></AccordionItem>)}</Accordion></Card></div></section>

    <Dialog open={!!plan} onOpenChange={(open) => { if (!open) setSelected(null); }}>
      {plan && <DialogContent dir="rtl">
        <DialogHeader className="text-right">
          <DialogTitle>{plan.name}</DialogTitle>
          <DialogDescription>این پلن با اعتبار {toPersianNumber(term * 30)} روز و مبلغ {plan.prices[term].toLocaleString('fa-IR')} تومان از کیف پول مالک کسب‌وکار تأییدشده خریداری می‌شود. پلن نمایندگی فقط برای پروفایل نمایندگیِ تأییدشده توسط مدیر فعال است. جایگزینی با سطح بالاتر یا مدت طولانی‌تر با پرداخت کامل قیمت جدید انجام می‌شود؛ پلن قبلی بدون بازگشت مبلغ، زمان یا سهمیه پایان می‌یابد.</DialogDescription>
        </DialogHeader>
        {plan.id === 'agency' && <p className="text-sm text-muted-foreground">مالک نمایشگاه تأییدشده می‌تواند درخواست بررسی نمایندگی را از بخش اشتراک پنل ثبت کند.</p>}
        <div className="flex flex-wrap gap-2">
          {plan.id === 'agency' && user?.businessAccess?.is_owner && <Button onClick={() => navigateTo(user.businessAccess?.kind === 'agency' ? 'agency-dashboard' : 'gallery-dashboard', { tab: 'subscription', term })}>رفتن به پنل کسب‌وکار</Button>}
          {!user && plan.id === 'agency' && <Button onClick={() => navigateTo('login', { returnTo: 'tariffs' })}>ورود به حساب</Button>}
          {!user && plan.id !== 'agency' && <Button onClick={() => navigateTo('register', { registrationType: 'gallery' })}>ثبت‌نام نمایشگاه</Button>}
          <Button variant="outline" onClick={() => setSelected(null)}>بستن</Button>
        </div>
      </DialogContent>}
    </Dialog>
  </div>;
}
