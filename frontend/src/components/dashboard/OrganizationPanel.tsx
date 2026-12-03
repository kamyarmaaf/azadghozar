'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { OrganizationDirectory } from './OrganizationDirectory';
import { useDashboardSection } from '@/hooks/use-dashboard-section';
import { ReferralTab } from '@/components/dashboard/ReferralTab';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Car, ClipboardList, FileText, LayoutDashboard, RefreshCw, BarChart3, MessageSquareText, ShieldCheck, ChevronLeft, Send, Clock3, Settings } from 'lucide-react';
import { operations } from '@/lib/operations-api';
import { emptyCaseQuery, getCaseList, type CaseQuery, type CaseRecord as Case, type CaseStatus } from '@/lib/case-api';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/stores/auth';
import { RoleDashboard } from './RoleDashboard';
import { TabsContent } from '@/components/ui/tabs';
import { NotificationPanel } from './ActivityPanels';
import { ContentManagementPanel } from './ContentManagementPanel';
import { OrganizationReportsPanel } from './OrganizationReportsPanel';
import { ProfileSettingsForm } from './ProfileSettingsForm';

const statuses: Record<string, string> = { new: 'جدید', reviewing: 'در حال بررسی', resolved: 'رسیدگی‌شده' };
const caseColors: Record<string, string> = { new: 'border-sky-200 bg-sky-50 text-sky-800', reviewing: 'border-amber-200 bg-amber-50 text-amber-800', resolved: 'border-emerald-200 bg-emerald-50 text-emerald-800' };
const caseDate = (value: string) => new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const canReview = (role?: string) => Boolean(role && ['org', 'free_zone_supervisor', 'admin'].includes(role));

export function OrganizationCases({ reviewer = false, onReviewed }: { reviewer?: boolean; onReviewed?: () => void }) {
  const user = useAuth((state) => state.currentUser);
  if (!user || (reviewer && !canReview(user.role))) return <p role="alert">دسترسی به این پرونده‌ها مجاز نیست.</p>;
  return <CasesContent key={`${user.id}:${user.role}:${reviewer}`} reviewer={reviewer} onReviewed={onReviewed} />;
}

function CasesContent({ reviewer, onReviewed }: { reviewer: boolean; onReviewed?: () => void }) {
  const [items, setItems] = useState<Case[]>([]);
  const [query, setQuery] = useState<CaseQuery>(emptyCaseQuery);
  const page = query.page;
  const [count, setCount] = useState(0);
  const [next, setNext] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const actionLock = useRef(false);
  const alive = useRef(true);
  const [source, setSource] = useState('');
  const session = getAuthSessionVersion();
  const path = reviewer ? 'organization' : 'cases';
  const sourceKey = JSON.stringify([query, revision]);
  const fetching = loading || source !== sourceKey;
  const visible = source === sourceKey ? items : [];
  const filtered = Boolean(query.q.trim() || query.requester.trim() || query.status);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  if (useInputsChanged([reviewer, query, revision, session, page, sourceKey])) {
      setLoading(true);
      setNext(false);
      setError('');
      setItems([]);
      setSource(sourceKey);
  }
  useEffect(() => {
    const controller = new AbortController();

    const timer = window.setTimeout(() => { void getCaseList(reviewer, query, controller.signal).then((data) => {
      if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
      setItems(data.results); setCount(data.count); setNext(Boolean(data.next));
    }).catch((failure) => {
      if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
      if (failure instanceof ApiError && failure.status === 404 && page > 1) {
        setQuery(current => ({ ...current, page: Math.max(1, current.page - 1) }));
        return;
      }
      setError(failure instanceof Error ? failure.message : 'دریافت پرونده‌ها انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setLoading(false); }); }, query.q.trim() || query.requester.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [reviewer, query, revision, session, page, sourceKey]);

  useEffect(() => {
    if (!error) return;
    const recover = () => {
      if (document.visibilityState === 'visible' && !actionLock.current) {
        setRevision((value) => value + 1);
      }
    };
    window.addEventListener('online', recover);
    window.addEventListener('focus', recover);
    return () => {
      window.removeEventListener('online', recover);
      window.removeEventListener('focus', recover);
    };
  }, [error]);

  async function submit(event: React.FormEvent<HTMLFormElement>, id?: number) {
    event.preventDefault();
    if (actionLock.current || (reviewer && fetching) || session !== getAuthSessionVersion()) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const listing = normalizeAuthDigits(String(values.listing ?? '').trim());
    setNotice('');
    if (listing && (!/^\d+$/.test(listing) || !Number.isSafeInteger(Number(listing)) || Number(listing) < 1)) {
      setSaveError('شماره آگهی را به صورت یک عدد صحیح مثبت وارد کنید.');
      return;
    }
    const data = id ? { status: values.status, response: String(values.response || '').trim() }
      : { subject: String(values.subject || '').trim(), description: String(values.description || '').trim(), ...(listing ? { listing: Number(listing) } : {}) };
    if ('status' in data && data.status === 'resolved' && !data.response) { setSaveError('برای بستن پرونده، نتیجه رسیدگی را وارد کنید.'); return; }
    if ('subject' in data && (!data.subject || !data.description)) { setSaveError('موضوع و شرح درخواست را وارد کنید.'); return; }
    actionLock.current = true; setSaving(true); setSaveError('');
    try {
      const saved = await operations<Case>(`${path}/${id ? `${id}/` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify(data) });
      if (!alive.current || session !== getAuthSessionVersion()) return;
      if (!id) {
        form.reset();
        setQuery(current => ({ ...current, page: 1 }));
      }
      setNotice(id ? 'نتیجه رسیدگی ذخیره شد.' : `گزارش ثبت شد. کد پیگیری ${saved.id.toLocaleString('fa-IR')}`);
      setRevision((value) => value + 1);
      if (id) onReviewed?.();
    } catch (failure) {
      if (!alive.current || session !== getAuthSessionVersion()) return;
      const invalidListing = failure instanceof ApiError && failure.status === 400 &&
        failure.payload !== null && typeof failure.payload === 'object' && 'listing' in failure.payload;
      setSaveError(invalidListing ? 'آگهی فعالی با این شماره پیدا نشد. شماره را بررسی کنید یا این فیلد را خالی بگذارید.'
        : failure instanceof Error ? failure.message : 'ثبت انجام نشد.');
    } finally {
      actionLock.current = false;
      if (alive.current && session === getAuthSessionVersion()) setSaving(false);
    }
  }

  function changePage(target: number) {
    setItems([]);
    setLoading(true);
    setQuery(current => ({ ...current, page: target }));
  }

  const busy = fetching || saving;
  return <section dir="rtl" aria-label={reviewer ? 'رسیدگی به شکایت‌ها' : 'پیگیری شکایت‌های من'} className="min-w-0 space-y-5" aria-busy={busy}>
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e6e0d8] bg-white p-4 sm:p-6">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#183B56]/[0.07] text-[#183B56]"><ShieldCheck className="size-5" aria-hidden="true" /></span>
        <div className="min-w-0"><h2 className="font-bold leading-7 text-[#183B56] sm:text-lg">{reviewer ? 'رسیدگی به گزارش‌ها و شکایت‌ها' : 'گزارش و پیگیری شکایت'}</h2><p className="mt-1 text-xs leading-6 text-muted-foreground">{reviewer ? 'شرح پرونده را بررسی کنید و پاسخ و وضعیت رسیدگی را ثبت کنید.' : 'درخواست خود را ثبت کنید و پاسخ تیم رسیدگی را از همین بخش ببینید.'}</p></div>
      </div>
      <Button variant="outline" size="sm" disabled={busy} className="rounded-xl" onClick={() => setRevision((value) => value + 1)}><RefreshCw className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`} />تازه‌سازی پرونده‌ها</Button>
    </div>
    <div className="grid min-w-0 gap-3 rounded-2xl border border-[#e6e0d8] bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
      <label className="grid min-w-0 gap-2 text-sm">موضوع یا کد پیگیری<Input aria-label="جست‌وجوی موضوع یا کد پیگیری" placeholder="موضوع شکایت یا شماره پرونده" maxLength={100} disabled={saving} value={query.q} onChange={event => setQuery(current => ({ ...current, q: event.target.value, page: 1 }))} /></label>
      {reviewer && <label className="grid min-w-0 gap-2 text-sm">متقاضی<Input aria-label="جست‌وجوی متقاضی" placeholder="نام، نام کاربری، موبایل یا شناسه" maxLength={100} disabled={saving} value={query.requester} onChange={event => setQuery(current => ({ ...current, requester: event.target.value, page: 1 }))} /></label>}
      <label className="grid min-w-0 gap-2 text-sm">وضعیت پرونده<select aria-label="وضعیت پرونده" className="h-10 min-w-0 rounded-xl border bg-white px-3" disabled={saving} value={query.status} onChange={event => setQuery(current => ({ ...current, status: event.target.value as CaseStatus, page: 1 }))}><option value="">همه وضعیت‌ها</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <Button variant="outline" className="self-end" disabled={saving || !filtered} onClick={() => setQuery(emptyCaseQuery)}>پاک کردن فیلترها</Button>
    </div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<Button variant="outline" size="sm" disabled={busy} className="mr-2" onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button></div>}
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-7 text-emerald-800">{notice}</p>}
    {saveError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{saveError}</p>}
    <div className={`grid min-w-0 items-start gap-5 ${!reviewer ? 'xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]' : ''}`}>
    {!reviewer && <form onSubmit={(event) => void submit(event)} className="min-w-0 rounded-2xl border border-[#e6e0d8] bg-white p-5 sm:p-6">
      <fieldset disabled={saving} className="min-w-0 space-y-5">
        <legend className="mb-4 flex items-center gap-2 font-bold text-[#183B56]"><FileText className="size-4 text-[#9A7444]" aria-hidden="true" />ثبت گزارش یا شکایت</legend>
        <div className="space-y-2"><Label htmlFor="case-subject">موضوع</Label><Input id="case-subject" name="subject" required maxLength={180} placeholder="موضوع درخواست را کوتاه بنویسید" className="rounded-xl" /></div>
        <div className="space-y-2"><Label htmlFor="case-listing">شماره آگهی <span className="text-xs text-muted-foreground">(اختیاری)</span></Label><Input id="case-listing" name="listing" aria-label="شماره آگهی" inputMode="numeric" dir="ltr" maxLength={24} placeholder="مثلاً ۱۲۳" className="rounded-xl" /><p className="text-xs leading-6 text-muted-foreground">اگر درخواست دربارهٔ یک خودرو است، شمارهٔ آگهی آن را وارد کنید.</p></div>
        <div className="space-y-2"><Label htmlFor="case-description">شرح درخواست</Label><Textarea id="case-description" name="description" required maxLength={3000} rows={6} placeholder="اتفاقی که افتاده و موضوعی که نیاز به رسیدگی دارد را توضیح دهید…" className="min-h-36 rounded-xl leading-7" /></div>
        <p className="rounded-xl bg-[#f7f5f0] p-3 text-xs leading-6 text-muted-foreground">این پرونده برای رسیدگی داخلی آزادگذر ثبت می‌شود. پس از ثبت، کد پیگیری در اختیار شما قرار می‌گیرد.</p>
        <Button type="submit" className="w-full rounded-xl bg-[#183B56] hover:bg-[#234d6b]"><Send className="size-4" aria-hidden="true" />{saving ? 'در حال ثبت…' : 'ثبت گزارش'}</Button>
      </fieldset>
    </form>}
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1"><h3 className="flex items-center gap-2 font-bold text-[#183B56]"><ClipboardList className="size-4" aria-hidden="true" />{reviewer ? 'پرونده‌های ثبت‌شده' : 'پرونده‌های من'}</h3>{!fetching && !error && <span className="text-xs text-muted-foreground">{count.toLocaleString('fa-IR')} {filtered ? 'نتیجه' : 'پرونده'}</span>}</div>
      {fetching && <p role="status" className="rounded-2xl border bg-white p-5 text-sm text-muted-foreground">در حال دریافت پرونده‌ها…</p>}
      {!fetching && !error && visible.length === 0 && <div className="rounded-2xl border border-dashed border-[#dcd5ca] bg-white px-5 py-12 text-center"><ClipboardList className="mx-auto mb-3 size-9 text-[#b3986c]" aria-hidden="true" /><p className="font-semibold text-[#183B56]">{filtered ? 'پرونده‌ای با این فیلترها پیدا نشد.' : 'پرونده‌ای ثبت نشده است.'}</p><p className="mt-2 text-xs leading-6 text-muted-foreground">{filtered ? 'موضوع، متقاضی یا وضعیت انتخاب‌شده را تغییر دهید.' : reviewer ? 'درخواست‌های جدید کاربران در این بخش نمایش داده می‌شوند.' : 'درخواست‌هایی که ثبت می‌کنید، همراه با وضعیت و پاسخ در این بخش قرار می‌گیرند.'}</p></div>}
      {visible.map((item) => <article key={`${item.id}:${item.updated_at}`} data-case-id={item.id} className="min-w-0 overflow-hidden rounded-2xl border border-[#e6e0d8] bg-white">
        <div className="space-y-3 border-b border-[#eee9e2] p-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-medium text-muted-foreground">پروندهٔ #{item.id.toLocaleString('fa-IR')}</span><Badge variant="outline" className={`rounded-full px-2.5 py-1 text-[11px] ${caseColors[item.status] || ''}`}>{statuses[item.status] || item.status}</Badge></div>
          <h4 className="break-words font-bold leading-7 text-[#183B56]">{item.subject}</h4>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs leading-6 text-muted-foreground">
            {reviewer && item.requester_id != null && <span>ثبت‌کننده {item.requester_name ? `${item.requester_name} · ` : ''}کاربر شمارهٔ {item.requester_id.toLocaleString('fa-IR')}</span>}
            <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" aria-hidden="true" />{item.created_at ? `ثبت ${caseDate(item.created_at)}` : `به‌روزرسانی ${caseDate(item.updated_at)}`}</span>
            {item.listing && <a href={`/cars/${item.listing}`} className="inline-flex items-center gap-1 font-medium text-[#9A7444] hover:underline"><Car className="size-3.5" aria-hidden="true" />آگهی {item.listing.toLocaleString('fa-IR')}<ChevronLeft className="size-3" aria-hidden="true" /></a>}
          </div>
        </div>
        <div className="space-y-4 p-4 sm:p-5">
          <div><p className="mb-2 text-xs font-semibold text-muted-foreground">شرح درخواست</p><p className="whitespace-pre-wrap break-words text-sm leading-8">{item.description}</p></div>
          {item.response ? <div className="rounded-xl border border-[#dfe7e9] bg-[#f3f7f8] p-4"><p className="mb-2 flex items-center gap-2 text-xs font-bold text-[#183B56]"><MessageSquareText className="size-4" aria-hidden="true" />نتیجه رسیدگی</p><p className="whitespace-pre-wrap break-words text-sm leading-8">{item.response}</p><p className="mt-3 text-[11px] text-muted-foreground">آخرین به‌روزرسانی {caseDate(item.updated_at)}</p></div> : !reviewer && <p className="rounded-xl bg-[#f7f5f0] p-3 text-xs leading-6 text-muted-foreground">پاسخ رسیدگی هنوز ثبت نشده است. برای دریافت آخرین وضعیت، پرونده‌ها را تازه‌سازی کنید.</p>}
          {reviewer && <details className="group rounded-xl border border-[#e6e0d8]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl bg-[#faf8f4] px-4 py-3 text-sm font-semibold text-[#183B56] [&::-webkit-details-marker]:hidden">{item.response ? 'ویرایش نتیجه رسیدگی' : 'بررسی و ثبت پاسخ'}<ChevronLeft className="size-4 group-open:-rotate-90" aria-hidden="true" /></summary>
            <form key={item.updated_at} onSubmit={(event) => void submit(event, item.id)} className="border-t p-4"><fieldset disabled={busy} className="space-y-4">
              <div className="space-y-2"><label htmlFor={`case-status-${item.id}`} className="block text-sm">وضعیت پرونده</label><select id={`case-status-${item.id}`} name="status" defaultValue={item.status} className="w-full rounded-xl border bg-white p-2.5 text-sm sm:max-w-56">{Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></div>
              <div className="space-y-2"><label htmlFor={`case-response-${item.id}`} className="block text-sm">نتیجه رسیدگی</label><Textarea id={`case-response-${item.id}`} name="response" defaultValue={item.response} maxLength={3000} rows={4} className="rounded-xl leading-7" /><p className="text-xs leading-6 text-muted-foreground">این پاسخ برای ثبت‌کننده نمایش داده می‌شود. برای بستن پرونده، نتیجه را وارد و وضعیت را «رسیدگی‌شده» انتخاب کنید.</p></div>
              <Button type="submit" className="rounded-xl bg-[#183B56] hover:bg-[#234d6b]">{saving ? 'در حال ثبت…' : 'ذخیره نتیجه'}</Button>
            </fieldset></form>
          </details>}
        </div>
      </article>)}
      <nav aria-label="صفحه‌بندی پرونده‌ها" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6e0d8] bg-white p-3"><Button variant="outline" size="sm" disabled={page === 1 || busy} onClick={() => changePage(page - 1)}>قبلی</Button><span className="text-xs text-muted-foreground">صفحه {page.toLocaleString('fa-IR')}</span><Button variant="outline" size="sm" disabled={!next || busy} onClick={() => changePage(page + 1)}>بعدی</Button></nav>
    </div>
    </div>
  </section>;
}

export function OrganizationPanel() {
  const user = useAuth((state) => state.currentUser);
  if (!user || !canReview(user.role)) return <p role="alert" className="p-8">دسترسی به پنل سازمانی مجاز نیست.</p>;
  return <OrganizationContent key={`${user.id}:${user.role}`} />;
}

const sections = [
  { value: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { value: 'listings', label: 'آگهی‌ها', icon: Car },
  { value: 'businesses', label: 'کسب‌وکارها', icon: Building2 },
  { value: 'cases', label: 'پرونده‌ها', icon: ClipboardList },
  { value: 'permits', label: 'دفتر بررسی مجوزها', icon: FileText },
  { value: 'reports', label: 'گزارش‌های جامع', icon: BarChart3 },
  { value: 'referral', label: 'امتیازها و مزایا', icon: ShieldCheck },
  { value: 'settings', label: 'پروفایل و تنظیمات', icon: Settings },
];

function OrganizationContent() {
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useDashboardSection('org-panel');
  const session = getAuthSessionVersion();
  const refreshSummary = useCallback(() => setRevision((value) => value + 1), []);
  if (useInputsChanged([revision, session, tab])) {
      if (!(tab !== 'dashboard')) {
          setError('');
      }
  }
  useEffect(() => {
    if (tab !== 'dashboard') return;
    const controller = new AbortController();

    operations<Record<string, number>>('organization/summary/', { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted && session === getAuthSessionVersion()) setSummary(data);
    }).catch((failure) => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'دریافت آمار انجام نشد.'); });
    return () => controller.abort();
  }, [revision, session, tab]);
  return <RoleDashboard title="پنل سازمانی" layout="rail" sections={sections} value={tab} onChange={setTab}
    intro={<div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6e0d8] bg-white p-5">
      <div><h1 className="text-xl font-bold text-brand">پنل سازمانی آزادگذر</h1><p className="mt-1 text-sm text-muted-foreground">نظارت بر پرونده‌ها، آگهی‌ها و کسب‌وکارها</p></div>
      <NotificationPanel />
    </div>}>
    <TabsContent value="dashboard" className="mt-6 space-y-4">
    {error && <div role="alert" className="text-sm text-red-700">{error}<Button className="mr-2" variant="outline" onClick={refreshSummary}>تلاش دوباره برای آمار</Button></div>}
    {summary ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{Object.entries({ cases: 'کل پرونده‌ها', open_cases: 'پرونده‌های باز', active_listings: 'آگهی‌های فعال', verified_businesses: 'کسب‌وکارهای تأییدشده' }).map(([key, label]) => <div className="rounded-xl border p-4" key={key}><p className="text-sm">{label}</p><strong className="text-2xl">{(summary[key] ?? 0).toLocaleString('fa-IR')}</strong></div>)}</div> : !error && <p role="status">در حال دریافت آمار…</p>}
      <Button variant="outline" onClick={() => setTab('cases')}>مشاهده پرونده‌ها</Button>
    </TabsContent>
    <TabsContent value="cases" className="mt-6"><OrganizationCases reviewer onReviewed={refreshSummary} /></TabsContent>
    <TabsContent value="reports" className="mt-6"><OrganizationReportsPanel /></TabsContent>
    <TabsContent value="referral" className="mt-6"><ReferralTab /></TabsContent>
    <TabsContent value="settings" className="mt-6 rounded-2xl border bg-white p-5"><ProfileSettingsForm /></TabsContent>
    <TabsContent value="businesses" className="mt-6"><OrganizationDirectory kind="businesses" /></TabsContent>
    <TabsContent value="listings" className="mt-6"><OrganizationDirectory kind="listings" /></TabsContent>
    <TabsContent value="permits" className="mt-6 space-y-3">
      <p className="text-sm text-muted-foreground">ثبت دستی مدارک و نتیجه بررسی داخلی؛ این بخش مجوز رسمی صادر نمی‌کند.</p>
      <ContentManagementPanel resource="permits" />
    </TabsContent>
  </RoleDashboard>;
}
