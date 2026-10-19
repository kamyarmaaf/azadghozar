'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { operations, type Page } from '@/lib/operations-api';
import { getAuthSessionVersion } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/stores/auth';
import { NotificationPanel } from './ActivityPanels';
import { ContentManagementPanel } from './ContentManagementPanel';

interface Case { id: number; subject: string; description: string; status: string; response: string; listing: number | null; updated_at: string }
const statuses: Record<string, string> = { new: 'جدید', reviewing: 'در حال بررسی', resolved: 'رسیدگی‌شده' };
const canReview = (role?: string) => Boolean(role && ['org', 'free_zone_supervisor', 'admin'].includes(role));

export function OrganizationCases({ reviewer = false, onReviewed }: { reviewer?: boolean; onReviewed?: () => void }) {
  const user = useAuth((state) => state.currentUser);
  if (!user || (reviewer && !canReview(user.role))) return <p role="alert">دسترسی به این پرونده‌ها مجاز نیست.</p>;
  return <CasesContent key={`${user.id}:${user.role}:${reviewer}`} reviewer={reviewer} onReviewed={onReviewed} />;
}

function CasesContent({ reviewer, onReviewed }: { reviewer: boolean; onReviewed?: () => void }) {
  const [items, setItems] = useState<Case[]>([]);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [next, setNext] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const actionLock = useRef(false);
  const session = useRef(getAuthSessionVersion()).current;
  const path = reviewer ? 'organization' : 'cases';

  useEffect(() => {
    let active = true;
    setLoading(true); setItems([]); setNext(false); setError('');
    operations<Page<Case>>(`${path}/?page=${page}`).then((data) => {
      if (!active || session !== getAuthSessionVersion()) return;
      setItems(data.results); setCount(data.count); setNext(Boolean(data.next));
    }).catch((failure) => {
      if (active && session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'دریافت پرونده‌ها انجام نشد.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, page, revision, session]);

  async function submit(event: React.FormEvent<HTMLFormElement>, id?: number) {
    event.preventDefault();
    if (actionLock.current || loading || session !== getAuthSessionVersion()) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const data = id ? { status: values.status, response: String(values.response || '').trim() }
      : { subject: String(values.subject || '').trim(), description: String(values.description || '').trim(), listing: values.listing ? Number(values.listing) : null };
    if ('status' in data && data.status === 'resolved' && !data.response) { setError('برای بستن پرونده، نتیجه رسیدگی را وارد کنید.'); return; }
    if ('subject' in data && (!data.subject || !data.description)) { setError('موضوع و شرح درخواست را وارد کنید.'); return; }
    actionLock.current = true; setSaving(true); setError(''); setNotice('');
    try {
      await operations(`${path}/${id ? `${id}/` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify(data) });
      if (session !== getAuthSessionVersion()) return;
      if (!id) { form.reset(); setPage(1); }
      setNotice(id ? 'نتیجه رسیدگی ذخیره شد.' : 'گزارش ثبت شد و از همین بخش قابل پیگیری است.');
      setRevision((value) => value + 1);
      if (id) onReviewed?.();
    } catch (failure) {
      if (session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'ثبت انجام نشد.');
    } finally {
      actionLock.current = false;
      if (session === getAuthSessionVersion()) setSaving(false);
    }
  }

  const busy = loading || saving;
  return <section className="space-y-4" aria-busy={busy}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">{reviewer ? 'رسیدگی به گزارش‌ها و شکایت‌ها' : 'گزارش و پیگیری شکایت'}</h2><Button variant="outline" disabled={busy} onClick={() => setRevision((value) => value + 1)}><RefreshCw className="size-4" />تازه‌سازی پرونده‌ها</Button></div>
    <p className="text-sm text-muted-foreground">این پرونده‌ها برای رسیدگی داخلی آزادگذر ثبت می‌شوند.</p>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<Button variant="outline" size="sm" disabled={busy} className="mr-2" onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button></div>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {!reviewer && <form onSubmit={(event) => void submit(event)} className="space-y-3 rounded-xl border p-4"><fieldset disabled={busy} className="space-y-3"><Input name="subject" aria-label="موضوع" placeholder="موضوع" required maxLength={180} /><Input name="listing" aria-label="شماره آگهی" placeholder="شماره آگهی (اختیاری)" type="number" min={1} step={1} /><Textarea name="description" aria-label="شرح درخواست" placeholder="شرح درخواست" required maxLength={3000} /><Button type="submit">{saving ? 'در حال ثبت…' : 'ثبت گزارش'}</Button></fieldset></form>}
    {loading && <p role="status">در حال دریافت پرونده‌ها…</p>}
    {!loading && !error && items.length === 0 && <p className="rounded-xl border p-6 text-center text-muted-foreground">پرونده‌ای ثبت نشده است.</p>}
    {items.map((item) => <article key={item.id} className="space-y-3 rounded-xl border p-4">
      <h3 className="break-words font-semibold">#{item.id.toLocaleString('fa-IR')} · {item.subject}</h3>
      <p className="whitespace-pre-wrap break-words text-sm">{item.description}</p>
      <p className="text-sm">وضعیت: {statuses[item.status] || item.status}</p>
      {item.listing && <p className="text-sm">شماره آگهی: {item.listing.toLocaleString('fa-IR')}</p>}
      {reviewer ? <form key={item.updated_at} onSubmit={(event) => void submit(event, item.id)}><fieldset disabled={busy} className="space-y-3">
        <label htmlFor={`case-status-${item.id}`} className="block text-sm">وضعیت پرونده</label>
        <select id={`case-status-${item.id}`} name="status" defaultValue={item.status} className="rounded-lg border bg-background p-2 text-sm">{Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select>
        <label htmlFor={`case-response-${item.id}`} className="block text-sm">نتیجه رسیدگی</label>
        <Textarea id={`case-response-${item.id}`} name="response" defaultValue={item.response} maxLength={3000} />
        <Button type="submit">{saving ? 'در حال ثبت…' : 'ذخیره نتیجه'}</Button>
      </fieldset></form> : item.response && <p className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">نتیجه رسیدگی: {item.response}</p>}
    </article>)}
    <div className="flex flex-wrap items-center gap-3"><Button variant="outline" disabled={page === 1 || busy} onClick={() => setPage((value) => value - 1)}>قبلی</Button><span className="text-sm">صفحه {page.toLocaleString('fa-IR')}{!loading && !error && ` · ${count.toLocaleString('fa-IR')} پرونده`}</span><Button variant="outline" disabled={!next || busy} onClick={() => setPage((value) => value + 1)}>بعدی</Button></div>
  </section>;
}

export function OrganizationPanel() {
  const user = useAuth((state) => state.currentUser);
  if (!user || !canReview(user.role)) return <p role="alert" className="p-8">دسترسی به پنل سازمانی مجاز نیست.</p>;
  return <OrganizationContent key={`${user.id}:${user.role}`} />;
}

function OrganizationContent() {
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState('cases');
  const session = useRef(getAuthSessionVersion()).current;
  const refreshSummary = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setError('');
    operations<Record<string, number>>('organization/summary/').then((data) => {
      if (active && session === getAuthSessionVersion()) setSummary(data);
    }).catch((failure) => { if (active && session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'دریافت آمار انجام نشد.'); });
    return () => { active = false; };
  }, [revision, session]);
  return <section dir="rtl" className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">پنل سازمانی آزادگذر</h1><NotificationPanel /></div>
    {error && <div role="alert" className="text-sm text-red-700">{error}<Button className="mr-2" variant="outline" onClick={refreshSummary}>تلاش دوباره برای آمار</Button></div>}
    {summary ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{Object.entries({ cases: 'کل پرونده‌ها', open_cases: 'پرونده‌های باز', active_listings: 'آگهی‌های فعال', verified_businesses: 'کسب‌وکارهای تأییدشده' }).map(([key, label]) => <div className="rounded-xl border p-4" key={key}><p className="text-sm">{label}</p><strong className="text-2xl">{(summary[key] ?? 0).toLocaleString('fa-IR')}</strong></div>)}</div> : !error && <p role="status">در حال دریافت آمار…</p>}
    <nav aria-label="بخش‌های پنل سازمانی" className="flex flex-wrap gap-2">{[['cases', 'پرونده‌ها'], ['businesses', 'کسب‌وکارها'], ['listings', 'آگهی‌ها'], ['permits', 'دفتر بررسی مجوزها']].map(([key, label]) => <Button key={key} aria-pressed={tab === key} variant={tab === key ? 'default' : 'outline'} onClick={() => setTab(key)}>{label}</Button>)}</nav>
    {tab === 'cases' ? <OrganizationCases reviewer onReviewed={refreshSummary} /> : tab === 'permits' ? <><p className="text-sm text-muted-foreground">ثبت دستی مدارک و نتیجه بررسی داخلی؛ این بخش مجوز رسمی صادر نمی‌کند.</p><ContentManagementPanel resource="permits" /></> : <OrganizationDirectory key={tab} kind={tab} />}
  </section>;
}

function OrganizationDirectory({ kind }: { kind: string }) {
  const [data, setData] = useState<Page<Record<string, string | number | null>> | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const session = useRef(getAuthSessionVersion()).current;
  useEffect(() => {
    let active = true;
    setLoading(true); setData(null); setError('');
    operations<Page<Record<string, string | number | null>>>(`organization/${kind}/?page=${page}`).then((result) => {
      if (active && session === getAuthSessionVersion()) setData(result);
    }).catch((failure) => { if (active && session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'دریافت اطلاعات انجام نشد.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, page, revision, session]);
  const labels: Record<string, string> = { id: 'شناسه', name: 'نام', city: 'شهر', verification_status: 'وضعیت بررسی', license_number: 'شماره مجوز ثبت‌شده', license_issuer: 'مرجع صادرکننده', license_expires_at: 'انقضا', brand_name: 'برند', model_name: 'مدل', free_zone: 'منطقه آزاد', status: 'وضعیت' };
  const values: Record<string, string> = { verified: 'تأییدشده', unverified: 'تأییدنشده', pending: 'در انتظار بررسی', rejected: 'ردشده', suspended: 'تعلیق‌شده', active: 'فعال' };
  return <section className="space-y-4" aria-busy={loading}>
    {error && <div role="alert" className="text-sm text-red-700">{error}<Button variant="outline" className="mr-2" disabled={loading} onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button></div>}
    {loading && <p role="status">در حال دریافت…</p>}
    {data && <><p className="text-sm">{data.count.toLocaleString('fa-IR')} مورد</p>{!data.results.length && <p>موردی وجود ندارد.</p>}<div className="grid gap-4 sm:grid-cols-2">{data.results.map((row) => <dl key={row.id} className="space-y-2 rounded-xl border p-4">{Object.entries(row).map(([key, value]) => <div key={key} className="flex flex-wrap justify-between gap-3 text-sm"><dt className="text-muted-foreground">{labels[key] || key}</dt><dd className="min-w-0 break-words">{value === null || value === '' ? 'ثبت نشده' : values[String(value)] || (typeof value === 'number' ? value.toLocaleString('fa-IR') : value)}</dd></div>)}</dl>)}</div></>}
    <div className="flex items-center gap-3"><Button variant="outline" disabled={page === 1 || loading} onClick={() => setPage((value) => value - 1)}>قبلی</Button><span className="text-sm">صفحه {page.toLocaleString('fa-IR')}</span><Button variant="outline" disabled={!data?.next || loading} onClick={() => setPage((value) => value + 1)}>بعدی</Button></div>
  </section>;
}
