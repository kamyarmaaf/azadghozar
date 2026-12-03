'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAuth } from '@/stores/auth';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { toPersianNumber } from '@/lib/utils';
import { buildPageUrl } from '@/lib/routes';
import { auditAreas, getAdminReport, getAdminAudit, type AdminReport, type AdminAuditEvent, type AdminAuditPage } from '@/lib/admin-reports-api';

const dateOnly = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', month: 'short', day: 'numeric' });
const dateTime = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' });
const box = 'min-w-0 rounded-2xl border border-[#302218]/10 bg-[#fffefc] p-4 sm:p-5';
const metricLabels = { views: 'بازدید ثبت‌شدهٔ آگهی', contacts: 'کلیک تماس', users: 'کاربر ثبت‌نام‌شده', listings: 'آگهی ثبت‌شده', services: 'درخواست خدمات' };
const listingStatuses: Record<string, string> = { active: 'فعال', pending: 'در انتظار تأیید', rejected: 'ردشده', expired: 'منقضی', sold: 'فروخته‌شده' };
function chartDate(value: string) { return dateOnly.format(new Date(`${value}T12:00:00Z`)); }

export function AdminReportsPanel() {
  const user = useAuth(state => state.currentUser);
  return <ReportContent key={user?.id} />;
}
function ReportContent() {
  const [days, setDays] = useState(30), [revision, setRevision] = useState(0), [table, setTable] = useState(false);
  const [data, setData] = useState<AdminReport | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  if (useInputsChanged([days, revision])) {
      setData(null);
      setError('');
      setLoading(true);
  }
  useEffect(() => {
    const controller = new AbortController();
    getAdminReport(days, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت گزارش انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [days, revision]);
  function exportCsv() {
    if (!data) return;
    const rows = [['تاریخ', ...Object.values(metricLabels)], ...data.days.map(day => [day.date, day.views, day.contacts, day.users, day.listings, day.services])];
    const csv = '\uFEFF' + rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `azadgozar-daily-${days}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="min-w-0 space-y-5" dir="rtl">
    <section aria-label="گزارش عملکرد روزانه" className={`${box} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">گزارش عملکرد روزانه</h2><div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 text-sm">بازه گزارش<select aria-label="بازه گزارش روزانه" className="h-10 rounded-xl border bg-white px-3" value={days} onChange={event => setDays(Number(event.target.value))}>{[7, 30, 90].map(value => <option key={value} value={value}>{toPersianNumber(value)} روز اخیر</option>)}</select></label><Button size="sm" variant="outline" disabled={loading} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی گزارش</Button><Button size="sm" variant="outline" disabled={!data || loading} onClick={exportCsv}>دریافت CSV</Button></div></div>
      <p className="text-sm leading-7 text-muted-foreground">بازدید و کلیک تماس از رویدادهای ثبت‌شدهٔ آگهی‌ها محاسبه می‌شوند؛ تکرار یک بازدیدکننده برای همان آگهی در فاصلهٔ ۳۰ دقیقه یک‌بار ثبت می‌شود. بازدید مدیر و مالک آگهی در این رویدادها ثبت نمی‌شود.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm">در حال دریافت گزارش…</p>}
      {data && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{Object.entries(metricLabels).map(([key, label]) => <div key={key} className="rounded-xl border border-[#302218]/10 bg-[#f7f4ef] p-4"><strong className="block text-2xl text-[#183B56]">{toPersianNumber(data.totals[key as keyof typeof data.totals].toLocaleString('en-US'))}</strong><span className="mt-2 block text-xs text-muted-foreground">{label}</span></div>)}</div>
        <div aria-label="نمودار روزانه بازدید آگهی‌ها" className="h-64 min-w-0" dir="ltr"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.days} margin={{ left: 10, right: 10, top: 10 }}><CartesianGrid stroke="#ede7df" vertical={false} /><XAxis dataKey="date" tickFormatter={chartDate} tickLine={false} axisLine={false} minTickGap={24} /><Tooltip labelFormatter={value => chartDate(String(value))} formatter={(value: number, name: string) => [toPersianNumber(value), name === 'views' ? 'بازدید آگهی' : 'کلیک تماس']} /><Area type="monotone" dataKey="views" stroke="#183B56" fill="#183B56" fillOpacity={0.10} isAnimationActive={false} /><Area type="monotone" dataKey="contacts" stroke="#a97b3d" fill="#a97b3d" fillOpacity={0.10} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div>
        <p className="text-xs leading-6 text-muted-foreground">همهٔ روزها به وقت تهران هستند. آمار کاربران، آگهی‌ها و درخواست‌ها از رکوردهای موجود محاسبه می‌شود. «کلیک تماس» به معنای انجام تماس یا معامله نیست. آخرین دریافت: {dateTime.format(new Date(data.generated_at))}</p>
        <Button variant="outline" size="sm" aria-expanded={table} onClick={() => setTable(value => !value)}>{table ? 'بستن جدول روزانه' : 'نمایش جدول روزانه'}</Button>
        {table && <div className="max-w-full overflow-x-auto"><table className="w-full min-w-[650px] text-start text-sm"><caption className="sr-only">آمار روزانه به وقت تهران</caption><thead><tr className="border-b"><th className="p-3 text-start">روز</th>{Object.values(metricLabels).map(label => <th key={label} className="p-3 text-start">{label}</th>)}</tr></thead><tbody>{data.days.map(day => <tr key={day.date} className="border-b"><td className="p-3">{chartDate(day.date)}</td>{Object.keys(metricLabels).map(key => <td key={key} className="p-3">{toPersianNumber(day[key as keyof Omit<typeof day, 'date'>])}</td>)}</tr>)}</tbody></table></div>}
      </>}
    </section>
    {data && <div className="grid min-w-0 gap-5 lg:grid-cols-2"><section className={`${box} space-y-3`}><h2 className="font-bold">وضعیت فعلی آگهی‌ها</h2><dl className="grid grid-cols-2 gap-3">{Object.entries(listingStatuses).map(([key, label]) => <div key={key} className="rounded-xl bg-[#f7f4ef] p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-bold">{toPersianNumber(data.listing_statuses[key] ?? 0)}</dd></div>)}</dl></section><section className={`${box} space-y-3`}><h2 className="font-bold">پربازدیدترین آگهی‌ها در این بازه</h2>{data.top_listings.length ? <ol className="space-y-2">{data.top_listings.map(listing => <li key={listing.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-[#f7f4ef] p-3 text-sm"><a className="min-w-0 break-words text-[#183B56] underline" href={buildPageUrl('vehicle-details', { vehicleId: listing.id })}>{listing.title}</a><span>{toPersianNumber(listing.views)} بازدید</span></li>)}</ol> : <p className="text-sm text-muted-foreground">بازدیدی برای آگهی‌های موجود در این بازه ثبت نشده است.</p>}</section></div>}
    <AuditHistory />
  </div>;
}

function AuditHistory() {
  const [days, setDays] = useState(30), [area, setArea] = useState(''), [actorInput, setActorInput] = useState(''), [actor, setActor] = useState('');
  const [cursor, setCursor] = useState<string | null>(null), [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [data, setData] = useState<AdminAuditPage | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AdminAuditEvent | null>(null);
  function reset() { setCursor(null); setPage(1); setData(null); }
  useEffect(() => {
    const timer = setTimeout(() => { setActor(actorInput); setCursor(null); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [actorInput]);
  if (useInputsChanged([days, area, actor, cursor, revision])) {
      setData(null);
      setError('');
      setLoading(true);
  }
  useEffect(() => {
    const controller = new AbortController();
    getAdminAudit({ days, area, actor, cursor }, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت تاریخچه انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [days, area, actor, cursor, revision]);
  return <section aria-label="تاریخچه عملیات مدیران" className={`${box} space-y-4`}>
    <div className="flex flex-wrap justify-between gap-3"><h2 className="text-xl font-bold">تاریخچه عملیات مدیران</h2><Button size="sm" variant="outline" disabled={loading} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی تاریخچه</Button></div>
    <p className="text-sm leading-7 text-muted-foreground">درخواست‌های موفق مدیریت ثبت می‌شوند؛ تکرار یک درخواست موفق ممکن است یک ردیف جدید ایجاد کند. رمز، کلید سرویس و متن خصوصی درخواست ذخیره نمی‌شود. سوابق قدیمی مدیریت Django از لاگ موجود وارد شده‌اند؛ تغییرات قدیمی پنل سایت که قبلاً ثبت نشده‌اند قابل بازسازی نیستند.</p>
    <div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-sm">بازه تاریخچه<select aria-label="بازه تاریخچه" className="h-10 rounded-xl border bg-white px-3" value={days} onChange={event => { setDays(Number(event.target.value)); reset(); }}>{[7, 30, 90, 365, 0].map(value => <option key={value} value={value}>{value ? `${toPersianNumber(value)} روز اخیر` : 'همه سوابق'}</option>)}</select></label><label className="grid gap-1 text-sm">بخش<select aria-label="بخش عملیات" className="h-10 max-w-full rounded-xl border bg-white px-3" value={area} onChange={event => { setArea(event.target.value); reset(); }}><option value="">همه بخش‌ها</option>{Object.entries(auditAreas).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="grid gap-1 text-sm">شناسه مدیر (اختیاری)<Input aria-label="شناسه مدیر" value={actorInput} inputMode="numeric" maxLength={19} placeholder="مثلاً ۱۲" className="w-40" onChange={event => setActorInput(normalizeAuthDigits(event.target.value).replace(/[^0-9]/g, ''))} /></label></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p role="status" className="text-sm">در حال دریافت تاریخچه…</p> : data?.results.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">عملیاتی با این فیلترها ثبت نشده است.</p> : data?.results.map(event => <button key={event.id} type="button" onClick={() => setSelected(event)} className="block w-full min-w-0 space-y-2 rounded-xl border border-[#302218]/10 p-3 text-start hover:bg-[#f7f4ef]"><span className="flex flex-wrap justify-between gap-2"><strong className="break-words text-sm">{event.actor_label} · {event.action_label} {event.target_type}</strong><time className="text-xs text-muted-foreground" dateTime={event.created_at}>{dateTime.format(new Date(event.created_at))}</time></span><span className="block text-xs text-muted-foreground">{event.area_label}{event.target_id ? ` · شناسه ${event.target_id}` : ''}</span><span className="block text-xs font-semibold text-[#183B56]">مشاهده جزئیات</span></button>)}
    <nav aria-label="صفحه‌بندی تاریخچه مدیران" className="flex flex-wrap items-center justify-center gap-3"><Button variant="outline" size="sm" disabled={loading || !data?.previous} onClick={() => { setCursor(data!.previous); setPage(value => Math.max(1, value - 1)); }}>قبلی</Button><span className="text-sm">صفحه {toPersianNumber(page)}</span><Button variant="outline" size="sm" disabled={loading || !data?.next} onClick={() => { setCursor(data!.next); setPage(value => value + 1); }}>بعدی</Button></nav>
    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"><DialogHeader className="ps-7 text-start"><DialogTitle>جزئیات عملیات مدیر</DialogTitle><DialogDescription>اطلاعات رویداد ثبت‌شده، بدون محتوای خصوصی درخواست.</DialogDescription></DialogHeader>{selected && <dl className="space-y-3 text-sm">{[['مدیر', selected.actor_label], ['شناسه مدیر', selected.actor_id ?? 'حساب حذف‌شده'], ['عملیات', selected.action_label], ['بخش', selected.area_label], ['مورد', selected.target_type], ['شناسه مورد', selected.target_id || '—'], ['زمان به وقت تهران', dateTime.format(new Date(selected.created_at))], ['منبع', selected.source === 'api' ? 'پنل سایت' : 'مدیریت Django'], ['روش درخواست', selected.method || 'لاگ مدیریت Django'], ['کد پاسخ', selected.http_status ?? '—']].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-all">{String(value)}</dd></div>)}</dl>}</DialogContent></Dialog>
  </section>;
}
