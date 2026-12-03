'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/stores/auth';
import { getAuthSessionVersion } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';
import { organizationDatasets, getOrganizationReport, getOrganizationRows, downloadOrganizationReport, type OrganizationDataset, type OrganizationReportRows, type OrganizationReportSummary } from '@/lib/organization-reports-api';

const box = 'min-w-0 rounded-2xl border border-[#e6e0d8] bg-white p-4 sm:p-5';
const dateFormat = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' });
const labels: Record<string, string> = { new: 'جدید', reviewing: 'در حال بررسی', resolved: 'رسیدگی‌شده', recorded: 'ثبت بررسی داخلی', rejected: 'ردشده', active: 'فعال', pending: 'در انتظار تأیید', sold: 'فروخته‌شده', expired: 'منقضی', verified: 'تأییدشده', suspended: 'معلق' };
export function OrganizationReportsPanel() {
  const user = useAuth(state => state.currentUser);
  return <Reports key={`${user?.id}:${user?.role}`} />;
}
function Reports() {
  const [days, setDays] = useState(30), [dataset, setDataset] = useState<OrganizationDataset>('cases'), [state, setState] = useState(''), [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [summary, setSummary] = useState<OrganizationReportSummary | null>(null), [data, setData] = useState<OrganizationReportRows | null>(null);
  const [summaryRevision, setSummaryRevision] = useState(0);
  const [loading, setLoading] = useState(true), [summaryLoading, setSummaryLoading] = useState(true), [error, setError] = useState(''), [summaryError, setSummaryError] = useState(''), [downloading, setDownloading] = useState(false), [downloadError, setDownloadError] = useState('');
  const download = useRef<AbortController | null>(null);
  if (useInputsChanged([days, revision, summaryRevision])) {
      setSummary(null);
      setSummaryError('');
      setSummaryLoading(true);
  }
  useEffect(() => {
    const controller = new AbortController();
    getOrganizationReport(days, controller.signal).then(value => { if (!controller.signal.aborted) setSummary(value); }).catch(reason => { if (!controller.signal.aborted) setSummaryError(reason instanceof Error ? reason.message : 'دریافت آمار انجام نشد.'); }).finally(() => { if (!controller.signal.aborted) setSummaryLoading(false); });
    return () => controller.abort();
  }, [days, revision, summaryRevision]);
  if (useInputsChanged([days, dataset, state, page, revision])) {
      setData(null);
      setError('');
      setLoading(true);
  }
  useEffect(() => {
    const controller = new AbortController();
    getOrganizationRows({ days, dataset, state }, page, controller.signal).then(value => { if (!controller.signal.aborted) setData(value); }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت گزارش انجام نشد.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [days, dataset, state, page, revision]);
  if (useInputsChanged([days, dataset, state])) {
      setDownloadError('');
      setDownloading(false);
  }
  useEffect(() => {   return () => download.current?.abort(); }, [days, dataset, state]);
  async function exportCsv() {
    if (downloading) return;
    const controller = new AbortController(); download.current = controller;
    const session = getAuthSessionVersion(); setDownloading(true); setDownloadError('');
    try { await downloadOrganizationReport({ days, dataset, state }, controller.signal); }
    catch (reason) { if (!controller.signal.aborted && session === getAuthSessionVersion()) setDownloadError(reason instanceof Error ? reason.message : 'دریافت فایل انجام نشد.'); }
    finally { if (!controller.signal.aborted && session === getAuthSessionVersion()) setDownloading(false); }
  }
  return <section aria-label="گزارش‌های جامع سازمانی" className="min-w-0 space-y-5" dir="rtl">
    <div className={`${box} space-y-4`}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold text-[#183B56]">گزارش‌های جامع سازمانی</h2><Button variant="outline" size="sm" disabled={loading || summaryLoading} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی گزارش</Button></div>
    <p className="text-sm leading-7 text-muted-foreground">آمار رکوردهای موجود در سطح دسترسی فعلی پنل سازمانی. دفتر بررسی مجوزها، ثبت داخلی مدارک است و صدور یا استعلام رسمی محسوب نمی‌شود.</p>
    <label className="flex flex-wrap items-center gap-2 text-sm">بازه گزارش<select aria-label="بازه گزارش سازمانی" className="h-10 rounded-xl border bg-white px-3" value={days} onChange={event => { setDays(Number(event.target.value)); setPage(1); }}>{[7, 30, 90].map(value => <option key={value} value={value}>{toPersianNumber(value)} روز اخیر</option>)}</select></label>
    {summaryError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700"><span>{summaryError}</span><Button type="button" variant="outline" size="sm" onClick={() => setSummaryRevision(value => value + 1)}>تلاش دوباره برای دریافت آمار</Button></div>}
    {summaryLoading && <p role="status" className="text-sm">در حال دریافت آمار…</p>}
    {summary && <><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(organizationDatasets).map(([key, label]) => <div key={key} className="rounded-xl bg-[#f7f4ef] p-4"><strong className="block text-2xl text-[#183B56]">{toPersianNumber(summary.totals[key as OrganizationDataset])}</strong><span className="mt-2 block text-sm">{label}</span><p className="mt-1 text-xs leading-6 text-muted-foreground">{Object.entries(summary.groups[key as OrganizationDataset]).map(([status, count]) => `${labels[status] || status}: ${toPersianNumber(count)}`).join(' · ') || 'موردی ثبت نشده'}</p></div>)}</div>
    <div className="h-56 min-w-0" dir="ltr" aria-label="نمودار ثبت پرونده‌ها"><ResponsiveContainer width="100%" height="100%"><AreaChart data={summary.days}><CartesianGrid stroke="#ede7df" vertical={false} /><XAxis dataKey="date" tickFormatter={value => dateFormat.format(new Date(`${value}T12:00:00Z`))} minTickGap={40} /><Tooltip labelFormatter={value => dateFormat.format(new Date(`${value}T12:00:00Z`))} formatter={(value: number) => [toPersianNumber(value), 'پرونده ثبت‌شده']} /><Area dataKey="cases" stroke="#183B56" fill="#183B56" fillOpacity={0.1} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div></>}
    <p className="text-xs leading-6 text-muted-foreground">بازهٔ پرونده‌ها، آگهی‌ها و مجموعه‌ها بر اساس تاریخ ثبت است؛ دفتر مجوزها بر اساس آخرین به‌روزرسانی هر ردیف گزارش می‌شود. آمار کارت‌ها مستقل از فیلتر وضعیت فهرست است.</p></div>
    <div className={`${box} space-y-4`}><div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-sm">نوع گزارش<select aria-label="نوع گزارش سازمانی" className="h-10 max-w-full rounded-xl border bg-white px-3" value={dataset} onChange={event => { setDataset(event.target.value as OrganizationDataset); setState(''); setPage(1); }}>{Object.entries(organizationDatasets).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="grid gap-1 text-sm">وضعیت<select aria-label="وضعیت گزارش سازمانی" className="h-10 rounded-xl border bg-white px-3" value={state} onChange={event => { setState(event.target.value); setPage(1); }}><option value="">همه وضعیت‌ها</option>{Object.entries(data?.states || {}).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><Button disabled={downloading || loading || !data || data.count > data.export_limit} onClick={() => void exportCsv()}>{downloading ? 'در حال دریافت…' : 'دریافت خروجی CSV'}</Button></div>
    <p className="text-xs leading-6 text-muted-foreground">خروجی شامل همهٔ نتایج فیلترشده تا ۱۰۰هزار ردیف است؛ مشخصات تماس، شرح شکایت و یادداشت خصوصی در فایل قرار نمی‌گیرد. فایل با Excel سازگار است و تاریخ‌های آن میلادی استاندارد به وقت تهران هستند.</p>
    {data && data.count > data.export_limit && <p role="alert" className="text-sm text-amber-800">برای دریافت خروجی، بازه یا وضعیت را محدود کنید.</p>}
    {downloadError && <p role="alert" className="text-sm text-red-700">{downloadError}</p>}{error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p role="status" className="text-sm">در حال دریافت ردیف‌ها…</p> : data && <><h3 className="font-bold">{data.title} · {toPersianNumber(data.count)} ردیف</h3>{data.results.length === 0 ? <p className="py-5 text-sm text-muted-foreground">موردی با این فیلترها وجود ندارد.</p> : <div className="space-y-3">{data.results.map((row, index) => <article key={row.id ?? index} className="rounded-xl border p-3"><dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">{data.columns.map(column => { const value = row[column.key]; const display = value == null || value === '' ? '—' : column.type === 'datetime' ? timeFormat.format(new Date(String(value))) : column.type === 'date' ? dateFormat.format(new Date(`${value}T12:00:00Z`)) : column.type === 'choice' ? column.choices?.[String(value)] || String(value) : column.type === 'number' ? toPersianNumber(value) : String(value); return <div key={column.key}><dt className="text-xs text-muted-foreground">{column.label.replace(/ \(.*\)/, '')}</dt><dd className="mt-1 break-words">{display}</dd></div>; })}</dl></article>)}</div>}</>}
    <nav aria-label="صفحه‌بندی گزارش سازمانی" className="flex flex-wrap items-center justify-center gap-3"><Button variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>قبلی</Button><span className="text-sm">صفحه {toPersianNumber(page)}</span><Button variant="outline" size="sm" disabled={loading || !data?.next} onClick={() => setPage(value => value + 1)}>بعدی</Button></nav></div>
  </section>;
}
