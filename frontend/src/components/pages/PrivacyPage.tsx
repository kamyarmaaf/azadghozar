'use client';

import React, { useState } from 'react';
import {
  ShieldCheck, Eye, Database, Lock, Globe, Bell, UserX,
  ChevronDown, Clock, MessageSquare, CheckCircle2, Cookie,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNavigation } from '@/stores/navigation';
import { Card } from '@/components/ui/card';
import {
  Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { cn } from '@/lib/utils';

function PrivacyArticle({ number, title, children }: { number: string; title: string; children: React.ReactNode }) {
  return (
    <div className="py-4 border-b border-slate-100 last:border-0">
      <h4 className="font-semibold text-sm text-brand mb-2 flex items-start gap-2">
        <span className="bg-emerald-500/10 text-emerald-600 text-xs font-bold px-2 py-0.5 rounded flex-shrink-0 mt-0.5">{number}</span>
        {title}
      </h4>
      <div className="text-sm text-muted-foreground leading-7 mr-1">{children}</div>
    </div>
  );
}

interface PrivacySection {
  id: string;
  title: string;
  icon: LucideIcon;
  content: React.ReactNode;
}

export function PrivacyPage() {
  const { navigateTo } = useNavigation();
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    'data-collection': true,
    'data-usage': false,
    'data-protection': false,
    'cookies': false,
    'user-rights': false,
    'third-party': false,
    'children': false,
    'changes': false,
  });

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const sections: PrivacySection[] = [
    {
      id: 'data-collection',
      title: 'جمع‌آوری اطلاعات',
      icon: Database,
      content: (
        <>
          <PrivacyArticle number="۱" title="اطلاعات ارائه‌شده توسط کاربر">
            <p>اطلاعاتی که در حساب و فرم‌های خدمات ثبت می‌کنید، مانند نام، شماره موبایل، ایمیل اختیاری، نشانی، مشخصات خودرو و مدارک ارسالی، برای ارائه همان خدمات و پیگیری درخواست‌ها نگهداری می‌شوند. اطلاعاتی که برای انتشار در آگهی یا صفحه عمومی کسب‌وکار وارد می‌کنید، در همان بخش‌ها قابل نمایش هستند.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۲" title="اطلاعات جمع‌آوری‌شده به صورت خودکار">
            <p>رویدادهایی مانند مشاهده آگهی، انتخاب گزینه تماس و زمان ثبت فعالیت برای نمایش تاریخچه و تهیه آمار ذخیره می‌شوند. اطلاعات فنی اتصال، مانند نشانی IP و مشخصات مرورگر، نیز ممکن است هنگام پردازش درخواست‌ها و در گزارش‌های فنی سرویس میزبان استفاده شوند.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۳" title="اطلاعات ارتباطی">
            <p>پیام‌های گفتگو با فروشنده و پشتیبانی برای نمایش تاریخچه و ادامه مکالمه ذخیره می‌شوند. بستن گفتگو به معنی حذف پیام‌ها نیست و زمان حذف خودکار ثابتی برای آن‌ها تعیین نشده است. چت سامانه رمزنگاری سرتاسری ندارد؛ دسترسی به گفتگوها مطابق مجوزهای هر بخش کنترل می‌شود.</p>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'data-usage',
      title: 'نحوه استفاده از اطلاعات',
      icon: Eye,
      content: (
        <>
          <PrivacyArticle number="۴" title="اهداف پردازش اطلاعات">
            <ul className="list-disc list-inside space-y-1">
              <li>ارائه و بهبود خدمات پلتفرم</li>
              <li>احراز هویت و تایید هویت کاربران</li>
              <li>ارسال اعلان‌ها و نوتیفیکیشن‌های مرتبط با خدمات</li>
              <li>پیشگیری از تقلب و تخلفات</li>
              <li>ارائه پشتیبانی و پاسخ به سوالات کاربران</li>
              <li>تحلیل آماری برای بهبود تجربه کاربری</li>
            </ul>
          </PrivacyArticle>
          <PrivacyArticle number="۵" title="خبرنامه">
            <p>با عضویت در خبرنامه، نشانی ایمیل برای دریافت محتوای خبرنامه ثبت می‌شود. امکان لغو عضویت وجود دارد. ارسال واقعی ایمیل به فعال‌بودن و تنظیم سرویس ارسال وابسته است؛ ثبت عضویت به‌تنهایی به معنی ارسال ایمیل نیست.</p>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'data-protection',
      title: 'حفاظت از داده‌ها',
      icon: Lock,
      content: (
        <>
          <PrivacyArticle number="۶" title="امنیت اطلاعات">
            <p>در اتصال HTTPS، انتقال اطلاعات با TLS محافظت می‌شود؛ اتصال HTTP چنین حفاظتی ندارد. رمز عبور به‌صورت هش نگهداری می‌شود. این موضوع به معنی رمزنگاری همه اطلاعات ذخیره‌شده نیست: رمزنگاری جداگانه همه فیلدهای اطلاعات و فایل‌ها در برنامه فعال نیست.</p>
            <p className="mt-2">دسترسی به اطلاعات بر اساس حساب، نقش و مجوزهای هر بخش کنترل می‌شود. مدارک شناسنامه شخصی لینک عمومی ندارند و دسترسی اپراتور به آن‌ها نیازمند مجوز صاحب خودرو است. محدودبودن دسترسی، با رمزنگاری محتوای فایل متفاوت است.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۷" title="نگهداری اطلاعات و نسخه‌های پشتیبان">
            <p>تهیه، محل نگهداری، حفاظت و بازیابی نسخه‌های پشتیبان به تنظیمات نگهداری سرویس وابسته است. در نسخه فعلی، زمان‌بندی ثابت برای پاک‌کردن خودکار همه داده‌ها از پایگاه داده، فایل‌ها و نسخه‌های پشتیبان اعمال نمی‌شود. ثبت درخواست حذف، به‌تنهایی اطلاعات یا نسخه‌های پشتیبان را پاک نمی‌کند.</p>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'cookies',
      title: 'کوکی‌ها و فناوری‌های مشابه',
      icon: Cookie,
      content: (
        <>
          <PrivacyArticle number="۸" title="ذخیره‌سازی در مرورگر">
            <p>برای حفظ ورود و بعضی تنظیمات، اطلاعاتی در فضای ذخیره‌سازی مرورگر نگهداری می‌شود. پاک‌کردن اطلاعات سایت از تنظیمات مرورگر ممکن است باعث خروج از حساب یا از دست‌رفتن تنظیمات محلی شود؛ این کار حساب و اطلاعات ثبت‌شده در سامانه را حذف نمی‌کند.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۹" title="کاربردهای فعلی">
            <ul className="list-disc list-inside space-y-1">
              <li><strong>ورود:</strong> اطلاعات نشست ورود در مرورگر برای درخواست‌های حساب استفاده می‌شود.</li>
              <li><strong>مقایسه خودرو:</strong> فهرست مقایسه در نشست همان تب مرورگر نگهداری می‌شود.</li>
              <li><strong>پشتیبانی:</strong> شناسه گفتگو برای ادامه مکالمه در مرورگر ذخیره می‌شود.</li>
            </ul>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'user-rights',
      title: 'حقوق کاربران',
      icon: ShieldCheck,
      content: (
        <>
          <PrivacyArticle number="۱۰" title="دسترسی و ویرایش">
            <p>اطلاعات قابل ویرایش حساب در «پروفایل و تنظیمات» در دسترس است. تغییر شماره موبایل با تأیید پیامکی شماره فعلی و شماره جدید انجام می‌شود؛ برای حساب فاقد شماره، تأیید شماره جدید کافی است. برای اصلاح مواردی که در فرم قابل ویرایش نیستند، با پشتیبانی ارتباط بگیرید.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۱۱" title="حذف حساب و اطلاعات">
            <p>از مسیر «پروفایل و تنظیمات ← حریم خصوصی و اطلاعات حساب» می‌توانید با تأیید پیامکی شماره حساب، درخواست بررسی حذف ثبت کنید. کد پیگیری، وضعیت، تاریخچه و پاسخ مدیر در همان بخش نمایش داده می‌شوند و درخواست تا پیش از اجرای حذف قابل لغو است.</p>
            <p className="mt-2">ثبت یا تأیید درخواست توسط مدیر، حساب را خودکار حذف یا غیرفعال نمی‌کند. اجرای حذف مرحله‌ای جداگانه است و نیاز به بررسی تعهدات، کیف پول، مزایده‌ها، خدمات باز و سوابق مرتبط با دیگران دارد. برای تکمیل حذف، مهلت قطعی در سامانه تعیین نشده است؛ حذف فوری همه سوابق، فایل‌ها و نسخه‌های پشتیبان نیز انجام نمی‌شود.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۱۲" title="دریافت خروجی اطلاعات شخصی">
            <p>در همان بخش حریم خصوصی، با ورود به حساب و تأیید پیامکی می‌توانید خروجی JSON دریافت کنید. امکان دریافت در همان نشست تأییدشده تا ۱۵ دقیقه پس از تأیید فراهم است؛ پس از انقضا یا ورود در نشست دیگری، درخواست تازه ثبت کنید.</p>
            <p className="mt-2">خروجی شامل اطلاعات متنی حساب و سوابق متصل به آن، از جمله آگهی‌ها، علاقه‌مندی‌ها، پیام‌های ارسالی شما به کاربران، گفتگوهای پشتیبانی، درخواست‌ها، کیف پول و سوابق خودروهای شخصی است. مشخصات مدارک و رسانه‌ها به‌صورت فهرست ارائه می‌شوند؛ محتوای عکس، ویدیو و فایل مدارک در JSON قرار نمی‌گیرد. اصل فایل‌های قابل دسترس را از بخش مربوطه دریافت کنید.</p>
            <p className="mt-2">توکن‌های ورود، رمز، کدهای تأیید و داده‌های نامرتبط سایر کاربران در خروجی قرار نمی‌گیرند. خروجی شخصی CSV، انتقال مستقیم به سرویس دیگر و دریافت یک فایل شامل همه پیوست‌ها در نسخه فعلی ارائه نمی‌شود. فایل دانلودشده حاوی اطلاعات شخصی است؛ آن را در محل مطمئن نگهداری کنید.</p>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'third-party',
      title: 'اشخاص ثالث',
      icon: Globe,
      content: (
        <>
          <PrivacyArticle number="۱۳" title="افشای اطلاعات به اشخاص ثالث">
            <p>بعضی امکانات برای انجام درخواست شما از سرویس‌های بیرونی استفاده می‌کنند. اطلاعات ارسالی به سرویس فعال و تنظیمات آن وابسته است:</p>
            <ul className="list-disc list-inside space-y-1 mt-2">
              <li>برای ارسال کد تأیید، شماره مقصد و کد به سرویس پیامکی متصل فرستاده می‌شوند.</li>
              <li>در صورت فعال‌بودن سرویس بیرونی دستیار هوشمند، متن پرسش و بخشی از تاریخچه اخیر پشتیبانی برای تولید پاسخ به آن سرویس ارسال می‌شود.</li>
              <li>در صورت فعال‌بودن ارسال ایمیل، نشانی گیرنده و محتوای پیام از طریق سرویس ایمیل تنظیم‌شده پردازش می‌شوند.</li>
            </ul>
            <p className="mt-2">در گفتگوها رمز، کد یک‌بارمصرف، اطلاعات بانکی یا تصویر مدارک حساس ارسال نکنید. اطلاعات آگهی و صفحه عمومی کسب‌وکار نیز مطابق محتوایی که برای انتشار ثبت کرده‌اید، در اختیار بازدیدکنندگان آن بخش قرار می‌گیرند.</p>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'children',
      title: 'حریم کودکان',
      icon: UserX,
      content: (
        <>
          <PrivacyArticle number="۱۴" title="سنین مجاز">
            <p>خدمات آزادگذر برای کاربران ۱۸ سال به بالا در نظر گرفته شده است. تشخیص سن و غیرفعال‌کردن حساب بر اساس سن، به‌صورت خودکار در سامانه انجام نمی‌شود. موارد مشکوک را برای بررسی به پشتیبانی گزارش دهید.</p>
          </PrivacyArticle>
        </>
      ),
    },
    {
      id: 'changes',
      title: 'تغییرات و تماس',
      icon: Bell,
      content: (
        <>
          <PrivacyArticle number="۱۵" title="تغییرات سیاست حریم خصوصی">
            <p>متن به‌روزشده همراه با تاریخ بازبینی در همین صفحه نمایش داده می‌شود. اطلاع‌رسانی جداگانه درباره تغییرات، نیازمند انتشار اعلان توسط مدیر سامانه است و به‌صورت خودکار با تغییر این صفحه انجام نمی‌شود.</p>
          </PrivacyArticle>
          <PrivacyArticle number="۱۶" title="تماس با ما">
            <p>برای هرگونه سوال درباره سیاست حریم خصوصی یا درخواست مرتبط با اطلاعات شخصی خود، از طریق{' '}
              <button
                type="button"
                onClick={() => navigateTo('contact')}
                className="text-gold-dark hover:underline font-medium"
              >
                صفحه تماس با ما
              </button>{' '}
              با تیم پشتیبانی ارتباط برقرار کنید.
            </p>
          </PrivacyArticle>
        </>
      ),
    },
  ];

  const lastUpdated = '۶ آذر ۱۴۰۵';

  return (
    <section className="min-h-screen bg-background">
      <div className="max-w-4xl mx-auto px-4 py-6">
        <p role="status" className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-950">این متن امکانات فعلی مدیریت اطلاعات حساب را توضیح می‌دهد. وضعیت اتصال HTTPS، نگهداری نسخه‌های پشتیبان و سرویس‌های بیرونی به تنظیمات محیط اجرا وابسته است.</p>
        <Breadcrumb className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink onClick={() => navigateTo('home')} className="cursor-pointer">خانه</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>حریم خصوصی</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        {/* Hero */}
        <section className="bg-gradient-brand rounded-2xl p-8 md:p-12 text-white mb-8 shadow-premium-lg relative overflow-hidden">
          <div className="absolute top-0 left-0 w-64 h-64 bg-gold/10 rounded-full -translate-x-1/2 -translate-y-1/2" />
          <div className="absolute bottom-0 right-0 w-48 h-48 bg-gold/10 rounded-full translate-x-1/2 translate-y-1/2" />
          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-white/10">
                <ShieldCheck className="size-7 text-gold" />
              </div>
              <h1 className="text-2xl md:text-3xl font-bold">سیاست حریم خصوصی</h1>
            </div>
            <p className="text-white/70 leading-7 text-sm md:text-base">
              حفظ امنیت و حریم خصوصی اطلاعات شما برای ما اهمیت ویژه‌ای دارد. این صفحه توضیح می‌دهد که چه اطلاعاتی جمع‌آوری می‌شود و چگونه از آن‌ها محافظت می‌کنیم.
            </p>
            <div className="flex items-center gap-2 mt-4 text-white/50 text-xs">
              <Clock className="size-3.5" />
              <span>آخرین بازبینی فنی: {lastUpdated}</span>
            </div>
          </div>
        </section>

        {/* Quick Summary */}
        <Card className="shadow-premium mb-8 border-emerald-200">
          <div className="p-5">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle2 className="size-5 text-emerald-500" />
              <h3 className="font-semibold text-sm">امکانات فعلی شما</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                'ویرایش اطلاعات از پروفایل کاربری',
                'خروجی JSON با تأیید پیامکی و اعتبار ۱۵ دقیقه',
                'ثبت، پیگیری و لغو درخواست بررسی حذف حساب',
                'دسترسی به مدارک خصوصی بر اساس مجوز',
              ].map((item) => (
                <div key={item} className="flex items-start gap-2 text-xs text-muted-foreground">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 flex-shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Sections */}
        <div className="space-y-3">
          {sections.map((section) => {
            const Icon = section.icon;
            const isOpen = openSections[section.id];
            return (
              <Card key={section.id} className="shadow-premium overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleSection(section.id)}
                  className="w-full flex items-center gap-3 p-4 md:p-5 text-right hover:bg-slate-50/50 transition-colors"
                >
                  <div className="p-2 rounded-lg bg-emerald-500/10 shrink-0">
                    <Icon className="size-5 text-emerald-600" />
                  </div>
                  <h2 className="flex-1 font-semibold text-sm md:text-base">{section.title}</h2>
                  <ChevronDown className={cn(
                    'size-5 text-muted-foreground transition-transform duration-200 shrink-0',
                    isOpen && 'rotate-180'
                  )} />
                </button>
                {isOpen && (
                  <div className="px-4 md:px-5 pb-5 border-t border-slate-100">
                    {section.content}
                  </div>
                )}
              </Card>
            );
          })}
        </div>

        {/* Contact */}
        <Card className="shadow-premium mt-8 border-amber-200">
          <div className="p-5 flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-100 shrink-0">
              <MessageSquare className="size-5 text-amber-600" />
            </div>
            <div>
              <h3 className="font-semibold text-sm mb-1">سوال درباره حریم خصوصی دارید؟</h3>
              <p className="text-xs text-muted-foreground leading-6">
                در صورت داشتن هرگونه سوال یا نگرانی درباره نحوه جمع‌آوری و استفاده از اطلاعات شخصی‌تان، از طریق{' '}
                <button
                  type="button"
                  onClick={() => navigateTo('contact')}
                  className="text-gold-dark hover:underline font-medium"
                >
                  صفحه تماس با ما
                </button>{' '}
                با ما در ارتباط باشید.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </section>
  );
}
