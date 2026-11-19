'use client';
import { NewsletterForm } from './NewsletterForm';
import { usePublicConfiguration } from '@/hooks/use-public-configuration';

import { ChevronLeft, Mail, Phone } from 'lucide-react';
import { useNavigation, type PageId } from '@/stores/navigation';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { isUpcomingPage } from '@/lib/feature-status';

interface FooterLink {
  label: string;
  pageId: PageId;
}

interface FooterSection {
  title: string;
  links: FooterLink[];
}

const navigationSections: FooterSection[] = [
  {
    title: 'خدمات ما',
    links: [
      { label: 'فروش خودرو', pageId: 'sell' },
      { label: 'خرید خودرو', pageId: 'buy' },
      { label: 'مزایده خودرو', pageId: 'auction' },
      { label: 'شناسنامه هوشمند', pageId: 'smart-id' },
      { label: 'بازرسی تخصصی', pageId: 'inspection' },
      { label: 'انتقال مالکیت', pageId: 'ownership-transfer' },
      { label: 'حمل و نقل', pageId: 'transportation' },
    ],
  },
  {
    title: 'دسترسی سریع',
    links: [
      { label: 'نمایندگی‌ها', pageId: 'dealerships' },
      { label: 'نمایشگاه‌ها', pageId: 'galleries' },
      { label: 'تعرفه‌ها', pageId: 'tariffs' },
      { label: 'وبلاگ', pageId: 'blog' },
      { label: 'سوالات متداول', pageId: 'faq' },
    ],
  },
  {
    title: 'آزاد گذر',
    links: [
      { label: 'درباره ما', pageId: 'about' },
      { label: 'تماس با ما', pageId: 'contact' },
      { label: 'قوانین و مقررات', pageId: 'terms' },
      { label: 'حریم خصوصی', pageId: 'privacy' },
    ],
  },
];

const footerContainer = 'mx-auto w-full max-w-[84rem] px-4 sm:px-6 md:px-8 xl:px-10';

export function Footer() {
  const settings = usePublicConfiguration()?.settings;
  const { navigateTo } = useNavigation();
  const siteName = settings?.site_name || 'آزاد گذر';

  return (
    <footer dir="rtl" className="mt-auto bg-[#183b56] text-white">
      <div className={`${footerContainer} py-8 sm:py-10 lg:py-12`}>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-5 lg:gap-10">
          <div className="min-w-0 lg:order-2 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <BrandLogo className="h-auto w-28 shrink-0" />
              <h3 className="bg-linear-to-br from-[#c8a06a] to-[#eadcc9] bg-clip-text text-xl font-bold text-transparent">{siteName}</h3>
            </div>
            <p className="mb-2 text-sm leading-7 text-white/75">معامله‌ای بر پایه شفافیت و اعتماد</p>
            <p className="text-sm leading-7 text-white/65">خرید و فروش خودروهای وارداتی و منطقه آزاد</p>
            {(settings?.support_phone || settings?.support_email) && (
              <div className="mt-6 flex flex-col items-start gap-2.5 text-sm text-white/75">
                {settings.support_phone && (
                  <a href={`tel:${settings.support_phone}`} className="flex max-w-full items-center gap-2 transition-colors hover:text-[#eadcc9]">
                    <Phone className="size-4 shrink-0" aria-hidden="true" />
                    <bdi dir="ltr">{settings.support_phone}</bdi>
                  </a>
                )}
                {settings.support_email && (
                  <a href={`mailto:${settings.support_email}`} className="flex max-w-full items-center gap-2 transition-colors hover:text-[#eadcc9]">
                    <Mail className="size-4 shrink-0" aria-hidden="true" />
                    <bdi dir="ltr" className="min-w-0 break-all">{settings.support_email}</bdi>
                  </a>
                )}
              </div>
            )}
          </div>

          <nav aria-label="پیوندهای پایین صفحه" className="grid grid-cols-3 gap-2 sm:gap-6 lg:order-1 lg:col-span-3">
            {navigationSections.map((section) => (
              <div key={section.title} className="min-w-0">
                <h4 className="mb-3 text-xs font-semibold text-white/90 sm:text-sm">{section.title}</h4>
                <ul className="flex flex-col gap-2">
                  {section.links.map((link) => (
                    <li key={link.pageId}>
                      <button
                        type="button"
                        onClick={() => navigateTo(link.pageId)}
                        className="group flex max-w-full flex-wrap items-center gap-x-1.5 text-right text-[11px] leading-5 text-white/65 transition-colors hover:text-[#eadcc9] sm:text-sm"
                      >
                        <ChevronLeft className="-mr-3.5 hidden size-3 shrink-0 opacity-0 transition-all group-hover:mr-0 group-hover:opacity-100 motion-reduce:transition-none lg:block" aria-hidden="true" />
                        <span>{link.label}</span>
                        {isUpcomingPage(link.pageId) && <span className="text-[10px] text-amber-200">به‌زودی</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        {(settings?.announcement || settings?.newsletter_enabled !== false) && (
          <div className="mt-8 space-y-4 border-t border-white/10 pt-6 sm:mt-10 sm:pt-8 lg:mt-12">
            {settings?.announcement && <p className="text-sm text-white/80">{settings.announcement}</p>}
            {settings?.newsletter_enabled !== false && <NewsletterForm />}
          </div>
        )}
      </div>

      <div className="border-t border-white/10">
        <div className={`${footerContainer} py-4`}>
          <div className="flex flex-col items-center justify-between gap-2 text-center text-xs text-white/65 md:flex-row md:text-start">
            <p>تمامی حقوق مادی و معنوی این وب‌سایت متعلق به {siteName} است.</p>
            <p>© {siteName}</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
