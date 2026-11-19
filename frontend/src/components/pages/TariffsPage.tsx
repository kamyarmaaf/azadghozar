'use client';

import { useState } from 'react';
import { Building2, Check, Crown, Shield, Star } from 'lucide-react';
import { useAuth } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
  { q: 'مبالغ نمایش داده شده قطعی هستند؟', a: 'مبالغ و دوره‌های این صفحه پیشنهادی‌اند و هنوز برای خرید فعال نیستند.' },
  { q: 'چطور درخواست نمایندگی ثبت کنم؟', a: 'مالک نمایشگاه تأییدشده می‌تواند از بخش اشتراک پنل نمایشگاه درخواست بررسی ثبت کند. نتیجه پس از بررسی مدیر در همان پنل نمایش داده می‌شود.' },
  { q: 'از کجا آگهی شخصی ثبت کنم؟', a: 'با انتخاب «شروع رایگان» به فرم ثبت آگهی می‌روید. آگهی بعد از بررسی مدیر منتشر می‌شود.' },
];

export function TariffsPage() {
  const { navigateTo } = useNavigation();
  const [term, setTerm] = useState<PlanTerm>(3);
  const user = useAuth((state) => state.currentUser);
  const [selected, setSelected] = useState<PlanId | null>(null);
  const plan = selected ? subscriptionPlans.find((item) => item.id === selected) : null;

  return <div className="min-h-screen bg-background" dir="rtl">
    <section className="relative overflow-hidden border-b border-border bg-[#f7f4ef] text-[#183b56]">
      <div className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 lg:px-10 py-10 sm:py-12 lg:py-16">
        <Breadcrumb className="mb-6"><BreadcrumbList><BreadcrumbItem><BreadcrumbLink onClick={() => navigateTo('home')} className="cursor-pointer">خانه</BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator /><BreadcrumbItem><BreadcrumbPage>تعرفه‌ها</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb>
        <div className="mx-auto max-w-2xl text-center"><div className="mb-5 inline-flex size-16 items-center justify-center rounded-2xl bg-gold/20"><Shield className="size-8 text-gold" /></div><h1 className="mb-3 text-3xl font-extrabold md:text-4xl">تعرفه و پلن‌ها</h1><p className="text-sm leading-7 text-muted-foreground md:text-base">طرح‌های فروش شخصی، اتوگالری و همکاری نمایندگی. مبالغ پلن‌های پولی پیشنهادی‌اند و خرید آنلاین فعال نیست.</p></div>
      </div>
    </section>

    <section className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 lg:px-10 relative z-20 -mt-8">
      <div className="mb-8 flex justify-center"><div role="group" aria-label="مدت اشتراک" className="flex rounded-2xl border border-[#D8CFC3] bg-white p-1 shadow-sm">{planTerms.map((value) => <button key={value} type="button" aria-pressed={term === value} onClick={() => setTerm(value)} className={cn('rounded-xl px-4 py-2 text-sm font-semibold transition-colors sm:px-6', term === value ? 'bg-[#183B56] text-white' : 'text-[#183B56] hover:bg-[#F3E8D7]')}>{toPersianNumber(value)} ماهه</button>)}</div></div>
      <div className="mb-10 grid grid-cols-1 items-stretch gap-5 sm:mb-12 md:grid-cols-2 lg:mb-16 xl:grid-cols-4 xl:gap-4">
        {subscriptionPlans.map((item) => { const theme = themes[item.id]; const Icon = icons[item.id]; return <div key={item.id} className="relative flex h-full min-w-0 flex-col pb-[68px]">
          <div className={cn('absolute inset-x-0 bottom-0 z-0 flex h-[104px] items-end rounded-[22px] border p-3 pt-10', theme.lower)}><button type="button" onClick={() => item.id === 'free' ? navigateTo('sell') : setSelected(item.id)} className={cn('h-11 w-full rounded-xl text-xs font-bold transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2', theme.button)}>{item.cta}</button></div>
          <article className={cn('relative z-10 flex min-h-[305px] flex-1 flex-col overflow-hidden rounded-[22px] border shadow-[0_16px_32px_rgba(31,35,40,0.16)]', theme.main, theme.text)}>
            <div className="p-5 pb-4"><div className="mb-5 flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-current/20"><Icon className="size-5" /></span><div className="min-w-0"><h2 className={cn('text-base font-extrabold leading-6', theme.text)}>{item.name}</h2><p className={cn('mt-1 text-xs leading-5', theme.muted)}>{item.description}</p></div></div>{item.badge && <span className="mb-3 inline-block rounded-full border border-current/20 px-2 py-1 text-[10px] font-bold">{item.badge}</span>}<div className="border-t border-current/15 pt-4"><p className={cn('text-2xl font-black', theme.text)}>{item.prices[term] === 0 ? 'رایگان' : `${toPersianNumber(item.prices[term].toLocaleString('en-US'))} تومان`}</p><p className={cn('mt-1 text-xs', theme.muted)}>{item.id === 'free' ? 'برای کاربر عادی' : `پیشنهادی برای ${toPersianNumber(term)} ماه`}</p></div></div>
            <div className="mx-5 border-t border-current/15" /><div className="flex-1 space-y-2 px-5 py-4 text-xs leading-5">{item.highlights.map((text) => <p key={text} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0" />{text}</p>)}</div>
          </article>
        </div>; })}
      </div>
    </section>

    <section className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 lg:px-10 py-10 sm:py-12 lg:py-16"><div className="mb-10 text-center"><h2 className="mb-2 text-2xl font-extrabold md:text-3xl">سؤالات متداول تعرفه‌ها</h2><p className="text-sm text-muted-foreground">پاسخ پرسش‌های رایج درباره اشتراک‌ها</p></div><div className="mx-auto max-w-3xl"><Card className="overflow-hidden py-0 shadow-sm"><Accordion type="single" collapsible className="w-full">{faqItems.map((item, i) => <AccordionItem key={item.q} value={`faq-${i}`}><AccordionTrigger className="px-6 text-right font-semibold hover:no-underline">{item.q}</AccordionTrigger><AccordionContent className="px-6 leading-7 text-muted-foreground">{item.a}</AccordionContent></AccordionItem>)}</Accordion></Card></div></section>

    <Dialog open={!!plan} onOpenChange={(open) => { if (!open) setSelected(null); }}>
      {plan && <DialogContent dir="rtl">
        <DialogHeader className="text-right">
          <DialogTitle>{plan.name}</DialogTitle>
          <DialogDescription>مبلغ پیشنهادی برای {toPersianNumber(term)} ماه، {plan.prices[term].toLocaleString('fa-IR')} تومان است. خرید این پلن هنوز فعال نیست.</DialogDescription>
        </DialogHeader>
        {plan.id === 'agency' && <p className="text-sm text-muted-foreground">مالک نمایشگاه تأییدشده می‌تواند درخواست بررسی نمایندگی را از بخش اشتراک پنل ثبت کند.</p>}
        <div className="flex flex-wrap gap-2">
          {plan.id === 'agency' && user?.businessAccess?.is_owner && <Button onClick={() => navigateTo(user.businessAccess?.kind === 'agency' ? 'agency-dashboard' : 'gallery-dashboard', { tab: 'subscription' })}>رفتن به پنل کسب‌وکار</Button>}
          {!user && plan.id === 'agency' && <Button onClick={() => navigateTo('login', { returnTo: 'tariffs' })}>ورود به حساب</Button>}
          {!user && plan.id !== 'agency' && <Button onClick={() => navigateTo('register', { registrationType: 'gallery' })}>ثبت‌نام نمایشگاه</Button>}
          <Button variant="outline" onClick={() => setSelected(null)}>بستن</Button>
        </div>
      </DialogContent>}
    </Dialog>
  </div>;
}
