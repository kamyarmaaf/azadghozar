'use client';

import type { ReactNode } from 'react';
import {
  Activity, ArrowLeftRight, BarChart3, Bell, Building2, Car, ChevronLeft, ClipboardCheck,
  CreditCard, FileText, Gavel, Headphones, LayoutDashboard, Mail, MessageSquareWarning, Newspaper, SearchCheck, Settings, Store, UserCog, Users,
  Star, ShieldCheck, type LucideIcon,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import type { DashboardMetricKey } from '@/lib/dashboard-api';
import { toPersianNumber } from '@/lib/utils';

export const adminSections: { value: string; label: string; icon: LucideIcon; upcoming?: string }[] = [
  { value: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { value: 'users', label: 'کاربران', icon: Users },
  { value: 'listings', label: 'آگهی‌ها', icon: Car },
  { value: 'catalog', label: 'برند، مدل، تیپ و بدنه', icon: Car },
  { value: 'dealers', label: 'نمایندگی‌ها', icon: Store },
  { value: 'galleries', label: 'نمایشگاه‌ها', icon: Building2 },
  { value: 'reviews', label: 'نظرات مجموعه‌ها', icon: Star },
  { value: 'auctions', label: 'مزایده‌ها', icon: Gavel },
  { value: 'services', label: 'خدمات', icon: ClipboardCheck },
  { value: 'transfers', label: 'درخواست‌های انتقال', icon: ArrowLeftRight },
  { value: 'inspections', label: 'درخواست‌های کارشناسی', icon: SearchCheck },
  { value: 'reports', label: 'گزارش‌ها', icon: BarChart3 },
  { value: 'jobs', label: 'پایش کارهای پس‌زمینه', icon: Activity },
  { value: 'complaints', label: 'گزارش‌ها و شکایت‌ها', icon: MessageSquareWarning },
  { value: 'support', label: 'پشتیبانی آنلاین', icon: Headphones },
  { value: 'role-requests', label: 'درخواست نقش', icon: UserCog },
  { value: 'newsletter', label: 'خبرنامه ایمیلی', icon: Mail },
  { value: 'broadcasts', label: 'اعلان همگانی', icon: Bell },
  { value: 'payment-gateways', label: 'درگاه‌های پرداخت', icon: CreditCard },
  { value: 'plans', label: 'پلن‌ها و خریدها', icon: CreditCard },
  { value: 'privacy-requests', label: 'درخواست‌های حذف حساب', icon: ShieldCheck },
  { value: 'referral', label: 'امتیازها و مزایای من', icon: Star },
  { value: 'content', label: 'مدیریت محتوا', icon: FileText },
  { value: 'homepage-slides', label: 'اسلایدر صفحهٔ اصلی', icon: FileText },
  { value: 'magazine', label: 'مجله خودرو', icon: Newspaper },
  { value: 'settings', label: 'پروفایل و تنظیمات', icon: Settings },
];

const stats: { label: string; icon: LucideIcon; target: string; metric?: DashboardMetricKey }[] = [
  { label: 'کاربران ثبت‌شده', icon: Users, target: 'users', metric: 'user_count' },
  { label: 'آگهی‌های فعال', icon: Car, target: 'listings', metric: 'active_listing_count' },
  { label: 'بازدید آگهی امروز', icon: Activity, target: 'reports', metric: 'listing_views_today' },
  { label: 'درخواست‌های باز انتقال', icon: ArrowLeftRight, target: 'transfers', metric: 'open_transfer_request_count' },
  { label: 'درخواست‌های باز کارشناسی', icon: SearchCheck, target: 'inspections', metric: 'open_inspection_request_count' },
];

const followUps: { label: string; target: string; metric: DashboardMetricKey }[] = [
  { label: 'آگهی در انتظار تأیید', target: 'listings', metric: 'pending_listing_count' },
  { label: 'درخواست تغییر نقش', target: 'role-requests', metric: 'pending_role_change_count' },
  { label: 'نمایندگی در انتظار بررسی', target: 'dealers', metric: 'pending_agency_count' },
  { label: 'نمایشگاه در انتظار بررسی', target: 'galleries', metric: 'pending_gallery_count' },
];

const dateFormatter = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran' });
const dayFormatter = new Intl.DateTimeFormat('fa-IR', { weekday: 'short', timeZone: 'Asia/Tehran' });
const panel = 'min-w-0 rounded-2xl border border-[#302218]/10 bg-[#fffefc] p-5';
const numberLabel = (value: number | undefined) => value === undefined ? '—' : toPersianNumber(value);
const quickSections = ['users', 'listings', 'dealers', 'galleries', 'auctions', 'services', 'transfers', 'inspections'];

export function AdminOverview({ onSelect, revision, children }: { onSelect: (section: string) => void; revision: number; children: ReactNode }) {
  const { summary, error, loading, reload } = useDashboardSummary(revision);
  const metrics = summary?.scope === 'platform' ? summary.metrics : undefined;
  const growth = summary?.scope === 'platform' ? summary.user_growth : undefined;
  const donut = [
    { name: 'فعال', value: metrics?.active_listing_count, fill: '#65452d' },
    { name: 'در انتظار', value: metrics?.pending_listing_count, fill: '#b58a50' },
    { name: 'ردشده', value: metrics?.rejected_listing_count, fill: '#b65d4b' },
  ];
  const statusReady = donut.every(({ value }) => typeof value === 'number');
  const hasListings = statusReady && donut.some(({ value }) => value && value > 0);

  return <div className="space-y-5">
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <span>{error}</span><Button variant="outline" size="sm" onClick={reload}>تلاش دوباره</Button>
    </div>}
    {loading && <p role="status" className="text-sm text-[#786f68]">در حال دریافت آمار داشبورد…</p>}
    <section aria-label="آمار کلیدی" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {stats.map(({ label, icon: Icon, target, metric }) => (
        <button key={label} type="button" onClick={() => onSelect(target)}
          className="group rounded-2xl border border-[#302218]/10 bg-[#fffefc] p-4 text-start shadow-[0_8px_24px_rgba(48,34,24,0.04)] transition-colors hover:border-[#b58a50] focus-visible:outline-2 focus-visible:outline-[#b58a50]">
          <span className="flex items-start justify-between">
            <span className="grid size-10 place-items-center rounded-xl bg-[#b58a50]/10 text-[#65452d]"><Icon className="size-5" /></span>
            <ChevronLeft className="size-4 text-[#9c6f37]" />
          </span>
          <strong className="mt-4 block text-2xl">{numberLabel(metric ? metrics?.[metric] : undefined)}</strong>
          <span className="mt-1 block text-sm text-[#786f68]">{label}</span>
        </button>
      ))}
    </section>

    <div className="grid gap-5 xl:grid-cols-[.85fr_1fr_1.2fr]">
      <section className={panel}>
        <h2 className="mb-4 font-black">پیگیری‌های مهم</h2>
        <div className="space-y-2">
          {followUps.map(({ label, target, metric }) => <button key={target} type="button" onClick={() => onSelect(target)}
            className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#f7f4ef] p-3 text-start text-sm hover:bg-[#eee5d8]">
            <span>{label}</span><strong>{numberLabel(metrics?.[metric])}</strong>
          </button>)}
        </div>
      </section>
      <section className={panel}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-black">فعالیت‌های اخیر</h2>
          <button type="button" className="text-xs text-[#65452d] underline" onClick={() => onSelect('reports')}>مشاهده تاریخچه</button>
        </div>
        {summary?.recent_admin_actions ? summary.recent_admin_actions.length ? <div className="mt-3 space-y-2">{summary.recent_admin_actions.map(event => <button type="button" key={event.id} onClick={() => onSelect('reports')} className="block w-full rounded-xl bg-[#f7f4ef] p-3 text-start text-xs"><strong className="block break-words">{event.actor_label} · {event.action_label} {event.target_type}</strong><time className="mt-1 block text-[#786f68]" dateTime={event.created_at}>{new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' }).format(new Date(event.created_at))}</time></button>)}</div> : <p className="mt-4 text-sm text-[#786f68]">هنوز عملیاتی ثبت نشده است.</p> : <p className="mt-4 text-sm text-[#786f68]">{loading ? 'در حال دریافت تاریخچه…' : 'تاریخچه در دسترس نیست.'}</p>}
      </section>
      {children}
    </div>

    <div className="grid gap-5 lg:grid-cols-[1.45fr_.8fr]">
      <section className={panel}>
        <h2 className="mb-5 font-black">رشد کاربران در ۷ روز اخیر</h2>
        {growth?.length ? <div className="h-56 min-w-0" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={growth} margin={{ left: 14, right: 14, top: 10 }}>
              <defs><linearGradient id="admin-growth-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b58a50" stopOpacity={0.3} /><stop offset="1" stopColor="#b58a50" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid stroke="#ede7df" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(value: string) => dayFormatter.format(new Date(value))} tickLine={false} axisLine={false} />
              <Tooltip labelFormatter={(value) => dateFormatter.format(new Date(String(value)))} formatter={(value: number) => [toPersianNumber(value), 'ثبت‌نام']} />
              <Area type="monotone" dataKey="count" stroke="#65452d" strokeWidth={2} fill="url(#admin-growth-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div> : <p className="text-sm text-[#786f68]">{loading ? 'در حال دریافت…' : 'آمار ثبت‌نام در دسترس نیست.'}</p>}
      </section>
      <section className={panel}>
        <h2 className="font-black">وضعیت آگهی‌ها</h2>
        {hasListings ? <div className="h-44 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={donut} dataKey="value" nameKey="name" innerRadius={45} outerRadius={68} paddingAngle={3} isAnimationActive={false}>
                {donut.map(({ name, fill }) => <Cell key={name} fill={fill} />)}
              </Pie>
              <Tooltip formatter={(value: number) => toPersianNumber(value)} />
            </PieChart>
          </ResponsiveContainer>
        </div> : <p className="my-5 text-sm text-[#786f68]">{loading ? 'در حال دریافت…' : statusReady ? 'در این وضعیت‌ها آگهی‌ای وجود ندارد.' : 'آمار وضعیت آگهی‌ها در دسترس نیست.'}</p>}
        <dl className="grid grid-cols-3 gap-2 text-center text-xs">
          {donut.map(({ name, value, fill }) => <div key={name}>
            <dt className="text-[#786f68]"><span aria-hidden="true" className="mx-auto mb-1 block size-2 rounded-full" style={{ backgroundColor: fill }} />{name}</dt>
            <dd className="mt-1 font-bold">{numberLabel(value)}</dd>
          </div>)}
        </dl>
      </section>
    </div>

    <section aria-labelledby="admin-shortcuts">
      <h2 id="admin-shortcuts" className="mb-3 font-black">دسترسی سریع</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {adminSections.filter(({ value }) => quickSections.includes(value)).map(({ value, label, icon: Icon, upcoming }) => (
          <button key={value} type="button" onClick={() => onSelect(value)} className="rounded-2xl border border-[#302218]/10 bg-[#fffefc] p-3 text-center hover:border-[#b58a50]">
            <Icon className="mx-auto mb-2 size-5 text-[#65452d]" />
            <span className="block text-xs font-bold">{label}</span>
            {upcoming && <span className="mt-1 block text-[11px] text-[#786038]">به‌زودی</span>}
          </button>
        ))}
      </div>
    </section>
  </div>;
}
