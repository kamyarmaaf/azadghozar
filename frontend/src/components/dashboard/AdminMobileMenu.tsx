'use client';

import { useEffect, useRef, useState } from 'react';
import { CircleHelp, Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { adminSections } from '@/components/dashboard/AdminOverview';
import {
  Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

export function AdminMobileMenu({ activeSection, onSelect, onHome }: {
  activeSection: string;
  onSelect: (section: string) => void;
  onHome: () => void;
}) {
  const [open, setOpen] = useState(false);
  const activeItem = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia('(min-width: 64rem)');
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [open]);

  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild>
      <button type="button" aria-label="باز کردن منوی مدیریت"
        className="shrink-0 rounded-xl border border-[#302218]/10 p-2.5 text-[#302218] hover:bg-[#f7f4ef] focus-visible:outline-2 focus-visible:outline-[#b58a50] lg:hidden">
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
      }}
      overlayClassName="bg-black/25 motion-reduce:animate-none"
      className="h-dvh w-[280px] max-w-[90vw] gap-0 border-0 bg-[#302218] text-white data-[state=closed]:duration-300 data-[state=open]:duration-300 motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none">
      <div className="flex h-20 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <SheetClose asChild>
            <button type="button" onClick={onHome} aria-label="صفحه اصلی آزادگذر"
              className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-[#b58a50]">
              <BrandLogo className="w-20" alt="" />
            </button>
          </SheetClose>
          <SheetTitle className="truncate font-black text-white">مدیریت آزادگذر</SheetTitle>
          <SheetDescription className="sr-only">بخش مورد نظر را انتخاب کنید.</SheetDescription>
        </div>
        <SheetClose asChild>
          <button type="button" aria-label="بستن منوی مدیریت"
            className="shrink-0 rounded-lg p-2 text-white/70 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#b58a50]">
            <X className="size-5" aria-hidden="true" />
          </button>
        </SheetClose>
      </div>

      <nav aria-label="منوی مدیریت" className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3">
        {adminSections.map(({ value, label, icon: Icon, upcoming }) => (
          <SheetClose key={value} asChild>
            <button type="button" ref={activeSection === value ? activeItem : undefined} aria-current={activeSection === value ? 'page' : undefined}
              onClick={() => onSelect(value)}
              className={cn('flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 text-start text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b58a50]',
                activeSection === value
                  ? 'border-[#b58a50]/60 bg-[#f7f4ef] font-bold text-[#302218]'
                  : 'border-transparent text-white/75 hover:bg-white/8 hover:text-white')}>
              <Icon className="size-[18px] shrink-0" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {upcoming && <span className="shrink-0 rounded-full bg-[#b58a50]/20 px-1.5 py-0.5 text-[10px]">به‌زودی</span>}
            </button>
          </SheetClose>
        ))}
      </nav>

      <div className="shrink-0 border-t border-white/10 px-3 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
        <SheetClose asChild>
          <button type="button" onClick={() => onSelect('support')}
            className="mb-2 flex w-full items-center gap-3 rounded-xl bg-white/7 p-3 text-start text-xs text-white/80 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#b58a50]">
            <CircleHelp className="size-5 shrink-0 text-[#b58a50]" aria-hidden="true" />
            <span><strong className="block text-sm text-white">پشتیبانی مدیران</strong>پاسخ‌گویی به مسائل سامانه</span>
          </button>
        </SheetClose>
      </div>
    </SheetContent>
  </Sheet>;
}
