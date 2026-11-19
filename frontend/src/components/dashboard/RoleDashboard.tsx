'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LogOut, Menu, X, BellRing, type LucideIcon } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ComingSoonNotice } from '@/components/ui/coming-soon';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import { cn } from '@/lib/utils';

export interface RoleDashboardSection {
  value: string;
  label: string;
  icon: LucideIcon;
  upcoming?: string;
}

interface RoleDashboardProps {
  title: string;
  sections: readonly RoleDashboardSection[];
  value: string;
  onChange: (value: string) => void;
  intro: ReactNode;
  children: ReactNode;
  layout?: 'sidebar' | 'rail';
  mobileNavigationIds?: readonly string[];
  primarySectionIds?: readonly string[];
}

const itemClass = 'h-auto min-h-11 min-w-0 gap-2 whitespace-normal rounded-lg px-3 py-2 text-start text-sm text-[#183b56]';
const activeClass = 'bg-[#183b56] text-white';

function SectionLabel({ section, buyerStyle = false }: { section: RoleDashboardSection; buyerStyle?: boolean }) {
  const Icon = section.icon;
  return <>
    <Icon className={buyerStyle ? 'size-[18px] shrink-0' : 'size-4 shrink-0'} aria-hidden="true" />
    <span className="flex-1">{section.label}</span>
    {section.upcoming && <span className="shrink-0 rounded bg-[#f5e8d7] px-1.5 py-0.5 text-[10px] text-[#6f4927]">به‌زودی</span>}
  </>;
}

export function RoleDashboard({ title, sections, value, onChange, intro, children, layout = 'sidebar', mobileNavigationIds, primarySectionIds }: RoleDashboardProps) {
  const user = useAuth((state) => state.currentUser);
  const logout = useAuth((state) => state.logout);
  const navigateTo = useNavigation((state) => state.navigateTo);
  const [open, setOpen] = useState(false);
  const activeItem = useRef<HTMLButtonElement>(null);
  const current = sections.find((section) => section.value === value);
  const sidebar = layout === 'sidebar';
  const mobileSections = mobileNavigationIds?.flatMap(id => sections.filter(section => section.value === id));
  const primarySections = primarySectionIds?.flatMap(id => sections.filter(section => section.value === id)) ?? sections;
  const otherSections = primarySectionIds ? sections.filter(section => !primarySectionIds.includes(section.value)) : [];
  const buyerStyle = Boolean(primarySectionIds);
  const desktopBreakpoint = buyerStyle ? '48rem' : '64rem';

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia(`(min-width: ${desktopBreakpoint})`);
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [desktopBreakpoint, open]);

  function leave() {
    logout();
    navigateTo('home');
  }

  const identity = <div className={cn('flex min-w-0 items-center gap-3', buyerStyle && 'px-2')}>
    <Avatar className="size-10">
      <AvatarImage src={user?.profilePhoto || undefined} alt="" />
      <AvatarFallback className="bg-[#183b56] text-white">{user?.avatar || 'آ'}</AvatarFallback>
    </Avatar>
    <div className="min-w-0">
      <p className={cn('truncate text-sm font-bold', buyerStyle ? 'text-foreground' : 'text-[#183b56]')}>{user?.name || title}</p>
      {!buyerStyle && <p className="truncate text-xs text-[#6f675f]">{title}</p>}
    </div>
  </div>;

  const nav = <TabsList aria-label={`بخش‌های ${title}`}
    className={cn('h-auto w-full gap-1 rounded-xl border border-[#e6e0d8] bg-white p-1',
      sidebar ? 'flex-col items-stretch justify-start border-0 p-2' : 'flex-wrap justify-start',
      buyerStyle && 'bg-transparent p-0 shadow-none')}>
    {primarySections.map((section) => <TabsTrigger key={section.value} value={section.value}
      className={cn(itemClass, 'flex-none justify-start hover:bg-[#f7f3ed] data-[state=active]:bg-[#183b56] data-[state=active]:text-white',
        buyerStyle && 'gap-3 rounded-xl text-[#626c71]')}>
      <SectionLabel section={section} buyerStyle={buyerStyle} />
    </TabsTrigger>)}
  </TabsList>;

  return <div className={cn('min-h-[70vh] bg-[#faf8f5] px-3 py-4 sm:px-6 sm:py-7',
    buyerStyle && 'bg-[#f3f0eb] px-4 pt-5 sm:px-6 md:px-8 xl:px-10')} dir="rtl">
    <Tabs dir="rtl" orientation={sidebar ? 'vertical' : 'horizontal'} value={value} onValueChange={onChange}
      className={cn('mx-auto max-w-[1500px] items-stretch gap-5', sidebar && 'lg:flex-row lg:items-start lg:gap-6',
        buyerStyle && 'max-w-[79rem] md:flex-row md:items-start md:gap-6')}>
      {sidebar && <aside className={cn('sticky top-24 hidden max-h-[calc(100dvh-7rem)] w-[250px] shrink-0 flex-col rounded-2xl border border-[#e6e0d8] bg-white shadow-sm lg:flex',
        buyerStyle && 'h-[calc(100dvh-7.5rem)] w-60 bg-[#f6f3ee] p-3 md:flex')}>
        <div className={cn('border-b border-[#e6e0d8] p-4', buyerStyle && 'px-0 pb-5 pt-3')}>{identity}</div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', buyerStyle && 'py-4')}>
          {nav}
          {!!otherSections.length && <details open={otherSections.some(section => section.value === value) || undefined} className="mt-2 text-sm text-[#626c71]">
            <summary className="cursor-pointer rounded-lg px-3 py-2 hover:bg-[#ece7e0]">سایر بخش‌ها</summary>
            <div className="mt-1 space-y-1">
              {otherSections.map(section => <button key={section.value} type="button" aria-current={value === section.value ? 'page' : undefined}
                onClick={() => onChange(section.value)} className={cn(itemClass, 'flex w-full items-center', value === section.value ? activeClass : 'hover:bg-[#ece7e0]')}>
                <SectionLabel section={section} buyerStyle />
              </button>)}
            </div>
          </details>}
        </div>
        <button type="button" onClick={() => navigateTo('listing-alerts')} className="flex items-center gap-2 border-t border-[#e6e0d8] px-4 py-3 text-start text-sm text-[#183b56] hover:bg-[#f7f3ed]"><BellRing className="size-4" />هشدار خودرو</button>
        <button type="button" onClick={leave} className={cn('flex items-center gap-2 border-t border-[#e6e0d8] px-4 py-3 text-start text-sm text-red-700 hover:bg-red-50',
          buyerStyle && 'mt-1 gap-3 px-3 pb-3 pt-4 text-red-600')}>
          <LogOut className="size-4" aria-hidden="true" />خروج از حساب
        </button>
      </aside>}
      <div className="min-w-0 flex-1">
        <div className={cn('mb-4 flex items-center gap-3 rounded-xl border border-[#e6e0d8] bg-white p-2.5 lg:hidden',
          buyerStyle && 'mb-5 border-0 bg-transparent p-0 md:hidden')}>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <button type="button" aria-label={`باز کردن منوی ${title}`} className="rounded-xl border border-[#e6e0d8] p-2 text-[#183b56]">
                <Menu className="size-5" aria-hidden="true" />
              </button>
            </SheetTrigger>
            <SheetContent side="right" dir="rtl" showCloseButton={false}
              onOpenAutoFocus={(event) => {
                const item = activeItem.current;
                if (!item) return;
                event.preventDefault();
                item.focus({ preventScroll: true });
                item.scrollIntoView({ block: 'nearest' });
              }} overlayClassName="bg-[#102b40]/30 motion-reduce:animate-none"
              className="h-dvh w-[286px] max-w-[90vw] gap-0 border-[#e6e0d8] bg-white data-[state=open]:duration-300 motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e6e0d8] p-4">
                <div className="min-w-0">
                  <SheetTitle className="sr-only">{title}</SheetTitle>
                  <SheetDescription className="sr-only">انتخاب بخش پنل</SheetDescription>
                  {identity}
                </div>
                <SheetClose asChild><button type="button" aria-label="بستن منو" className="rounded-lg p-2 hover:bg-[#f7f3ed]"><X className="size-5" /></button></SheetClose>
              </div>
              <nav aria-label={`بخش‌های ${title}`} className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3">
                {sections.map((section) => <SheetClose key={section.value} asChild>
                  <button type="button" ref={value === section.value ? activeItem : undefined} aria-current={value === section.value ? 'page' : undefined} onClick={() => onChange(section.value)}
                    className={cn(itemClass, 'flex w-full items-center', value === section.value ? activeClass : 'hover:bg-[#f7f3ed]')}>
                    <SectionLabel section={section} />
                  </button>
                </SheetClose>)}
              </nav>
              <div className="shrink-0 border-t border-[#e6e0d8] px-3 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
                <SheetClose asChild><button type="button" onClick={() => navigateTo('listing-alerts')} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[#183b56] hover:bg-[#f7f3ed]"><BellRing className="size-4" />هشدار خودرو</button></SheetClose>
                <SheetClose asChild><button type="button" onClick={leave} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-700 hover:bg-red-50">
                  <LogOut className="size-4" aria-hidden="true" />خروج از حساب
                </button></SheetClose>
              </div>
            </SheetContent>
          </Sheet>
          {buyerStyle ? <h1 className="truncate font-bold">{current?.label}</h1> : <span className="truncate text-sm font-bold text-[#183b56]">{current?.label}</span>}
        </div>
        {intro}
        {!sidebar && <div className="hidden lg:block">{nav}</div>}
        {children}
        {current?.upcoming && <TabsContent value={current.value} className="mt-6">
          <ComingSoonNotice title={current.label} detail={current.upcoming} />
        </TabsContent>}
      </div>
    </Tabs>
    {mobileSections && <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
      <nav aria-label="میان‌برهای حساب کاربری" className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5">
        {mobileSections.map(({ value: id, label, icon: Icon }) => <button key={id} type="button"
          aria-label={label} aria-current={id === value ? 'page' : undefined}
          onClick={() => {
            onChange(id);
            window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
          }}
          className={cn('flex min-h-14 min-w-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            id === value ? 'bg-[#183b56]/5 text-[#183b56]' : 'text-muted-foreground hover:bg-muted/60')}>
          <Icon className="size-6" aria-hidden="true" />
        </button>)}
      </nav>
    </div>}
  </div>;
}
