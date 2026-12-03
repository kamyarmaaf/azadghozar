'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useDashboardSection } from '@/hooks/use-dashboard-section';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { ReportAttachments } from '@/components/services/ReportAttachments';
import { CheckCircle, ClipboardCheck, Clock, Loader2, PlayCircle, RefreshCw, Settings } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { RoleDashboard } from '@/components/dashboard/RoleDashboard';
import { TabsContent } from '@/components/ui/tabs';
import { NotificationPanel } from '@/components/dashboard/ActivityPanels';
import { ProfileSettingsForm } from '@/components/dashboard/ProfileSettingsForm';
import { ReferralTab } from '@/components/dashboard/ReferralTab';
import { useAuth } from '@/stores/auth';
import { getAuthSessionVersion } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  fetchExpertServiceRequests,
  fetchExpertSummary,
  type ExpertSummary,
  updateExpertServiceRequest,
  type ServiceRequestRecord,
  type ServiceRequestStatus,
} from '@/lib/service-request-api';
import { cn, toPersianNumber } from '@/lib/utils';

const statusColors: Record<ServiceRequestStatus, string> = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  reviewing: 'bg-amber-50 text-amber-700 border-amber-200',
  assigned: 'bg-violet-50 text-violet-700 border-violet-200',
  in_progress: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

export function ExpertDashboardPage() {
  const currentUser = useAuth((state) => state.currentUser);
  if (!currentUser || currentUser.role !== 'expert') return <p role="alert" className="p-8">این پنل مخصوص کارشناسان است.</p>;
  return <ExpertDashboardContent key={`${currentUser.id}:${currentUser.role}`} />;
}

function ExpertDashboardContent() {
  const currentUser = useAuth((state) => state.currentUser);
  const [activeTab, setActiveTab] = useDashboardSection('expert-dashboard');
  const [items, setItems] = useState<ServiceRequestRecord[]>([]);
  const [nextUrl, setNextUrl] = useState<string | null>(null);
  const [previousUrl, setPreviousUrl] = useState<string | null>(null);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const [statusFilter, setStatusFilter] = useState<ServiceRequestStatus | ''>('');
  const [reportItem, setReportItem] = useState<ServiceRequestRecord | null>(null);
  const [report, setReport] = useState('');
  const [reportFiles, setReportFiles] = useState<File[]>([]);
  const [query, setQuery] = useState('');
  const [summary, setSummary] = useState<ExpertSummary | null>(null);
  const [summaryError, setSummaryError] = useState('');
  const [summaryRevision, setSummaryRevision] = useState(0);
  const [reportError, setReportError] = useState('');
  const [notice, setNotice] = useState('');
  const requestVersion = useRef(0);
  const requestController = useRef<AbortController | null>(null);
  const loadLock = useRef(false);
  const actionLock = useRef(false);
  const session = getAuthSessionVersion();
  const isCurrent = () => session === getAuthSessionVersion();

  const load = useCallback(async (next: string | null = null) => {
    if (loadLock.current || actionLock.current || session !== getAuthSessionVersion()) return;
    const version = ++requestVersion.current;
    const controller = new AbortController();
    requestController.current = controller;
    loadLock.current = true;
    setPageUrl(next);
    setLoading(true);
    setError('');
    try {
      const response = await fetchExpertServiceRequests({ nextUrl: next, query, status: statusFilter || undefined, signal: controller.signal });
      if (version !== requestVersion.current || session !== getAuthSessionVersion()) return;
      setItems(response.results);
      setNextUrl(response.next);
      setPreviousUrl(response.previous);
    } catch (requestError) {
      if (version === requestVersion.current && session === getAuthSessionVersion()) {
        setError(requestError instanceof Error ? requestError.message : 'دریافت مأموریت‌ها انجام نشد.');
      }
    } finally {
      if (version === requestVersion.current) { loadLock.current = false; setLoading(false); }
    }
  }, [session, statusFilter, query]);

  if (useInputsChanged([activeTab, load, query])) {
      if (!(activeTab !== 'missions')) {
          setItems([]);
          setNextUrl(null);
          setPreviousUrl(null);
          setPageUrl(null);
          setError('');
          setNotice('');
          setLoading(true);
      }
  }
  useEffect(() => {
    if (activeTab !== 'missions') return;


    const timer = window.setTimeout(() => void load(), query ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      requestController.current?.abort();
      requestVersion.current += 1;
      loadLock.current = false;
    };
  }, [activeTab, load, query]);

  if (useInputsChanged([activeTab, summaryRevision, session])) {
    if (activeTab === 'missions') {
      setSummary(null);
      setSummaryError('');
    }
  }
  useEffect(() => {
    if (activeTab !== 'missions') return;
    const controller = new AbortController();
    fetchExpertSummary(controller.signal).then(value => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setSummary(value); })
      .catch(e => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setSummaryError(e instanceof Error ? e.message : 'دریافت آمار انجام نشد.'); });
    return () => controller.abort();
  }, [activeTab, summaryRevision, session]);

  const changeStatus = async (
    item: ServiceRequestRecord,
    status: 'in_progress' | 'completed',
  ) => {
    if (actionLock.current || loadLock.current || !isCurrent()) return;
    const note = status === 'completed' ? report.trim() : item.expert_note;
    if (status === 'completed' && !note) { setReportError('گزارش کارشناسی را وارد کنید.'); return; }
    actionLock.current = true;
    setActionId(item.id); setError(''); setReportError(''); setNotice('');
    try {
      const updated = await updateExpertServiceRequest(item.id, status, note, status === 'completed' ? reportFiles : []);
      if (!isCurrent()) return;
      setItems((current) => current.flatMap((record) => record.id !== item.id ? [record]
        : !statusFilter || updated.status === statusFilter ? [updated] : []));
      setReportItem(null); setReport(''); setReportFiles([]); setSummaryRevision(value => value + 1);
      setNotice(status === 'completed' ? 'گزارش و تکمیل مأموریت ثبت شد.' : 'شروع مأموریت ثبت شد.');
    } catch (requestError) {
      if (!isCurrent()) return;
      const message = requestError instanceof Error ? requestError.message : 'تغییر وضعیت انجام نشد.';
      if (status === 'completed') setReportError(message); else setError(message);
    } finally {
      actionLock.current = false;
      if (isCurrent()) setActionId(null);
    }
  };

  const cards = [
    { label: 'ارجاع‌شده', value: summary?.assigned, icon: ClipboardCheck, color: 'text-violet-600 bg-violet-50' },
    { label: 'در حال انجام', value: summary?.in_progress, icon: RefreshCw, color: 'text-cyan-600 bg-cyan-50' },
    { label: 'تکمیل‌شده', value: summary?.completed, icon: CheckCircle, color: 'text-emerald-600 bg-emerald-50' },
  ];

  return (
    <RoleDashboard title="پنل کارشناس" sections={[
      { value: 'missions', label: 'مأموریت‌های من', icon: ClipboardCheck },
      { value: 'referral', label: 'امتیازها و مزایا', icon: CheckCircle },
      { value: 'settings', label: 'پروفایل و تنظیمات', icon: Settings },
    ]} value={activeTab} onChange={setActiveTab}
      intro={<div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6e0d8] bg-white p-5">
        <div className="flex items-center gap-4">
          <Avatar className="size-11"><AvatarImage src={currentUser?.profilePhoto || undefined} alt={currentUser?.name || ''} /><AvatarFallback className="bg-cyan-600 text-white font-bold">{currentUser?.avatar || 'ک'}</AvatarFallback></Avatar>
          <div><h1 className="text-xl font-bold">پنل کارشناس خودرو</h1><p className="text-sm text-muted-foreground">{currentUser?.name || 'کارشناس آزادگذر'}</p></div>
        </div>

        <NotificationPanel />
      </div>}>
      <TabsContent value="missions">
        <p className="mb-3 text-sm text-muted-foreground">آمار کلی مأموریت‌های شما، مستقل از صفحه و فیلتر جست‌وجو</p>
        {summaryError && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-sm text-red-700"><span>{summaryError}</span><Button type="button" variant="outline" size="sm" onClick={() => setSummaryRevision(value => value + 1)}>تلاش دوباره برای دریافت آمار</Button></div>}
        {!summary && !summaryError && <p role="status" className="mb-3 text-sm text-muted-foreground">در حال دریافت آمار مأموریت‌ها…</p>}
        <div role="region" aria-label="آمار کلی مأموریت‌ها" className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {cards.map((card) => { const Icon = card.icon; return <Card key={card.label}><CardContent className="p-5 flex items-center gap-4"><div className={cn('size-11 rounded-xl flex items-center justify-center', card.color)}><Icon className="size-5" /></div><div><p className="text-2xl font-bold">{card.value === undefined ? '—' : toPersianNumber(card.value)}</p><p className="text-sm text-muted-foreground">{card.label}</p></div></CardContent></Card>; })}
        </div>

        <Card>
          <CardHeader><CardTitle className="text-lg flex items-center gap-2"><ClipboardCheck className="size-5" />مأموریت‌های من</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Input aria-label="جست‌وجوی مأموریت‌ها" placeholder="نام، موبایل، خودرو یا کد پیگیری" maxLength={100} value={query} disabled={Boolean(actionId)} className="min-w-0 sm:max-w-sm" onChange={e => setQuery(e.target.value)} />
              <label htmlFor="expert-status" className="text-sm">وضعیت مأموریت</label>
              <select id="expert-status" value={statusFilter} disabled={Boolean(actionId)} onChange={(event) => setStatusFilter(event.target.value as ServiceRequestStatus | '')} className="rounded-lg border bg-background p-2 text-sm">
                <option value="">همه وضعیت‌ها</option><option value="reviewing">در حال بررسی</option><option value="assigned">ارجاع‌شده</option><option value="in_progress">در حال انجام</option><option value="completed">تکمیل‌شده</option><option value="cancelled">لغوشده</option>
              </select>
              <Button variant="outline" disabled={loading || Boolean(actionId)} onClick={() => { setSummaryRevision(value => value + 1); void load(); }}><RefreshCw className="size-4" />تازه‌سازی</Button>
            </div>
            {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
            <Dialog open={Boolean(reportItem)} onOpenChange={(open) => { if (!open && !actionLock.current) setReportItem(null); }}>
              <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto">
                <DialogHeader><DialogTitle>ثبت گزارش کارشناسی</DialogTitle><DialogDescription>گزارش برای درخواست‌کننده نمایش داده می‌شود. پس از ثبت، مأموریت تکمیل خواهد شد.</DialogDescription></DialogHeader>
                <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (reportItem) void changeStatus(reportItem, 'completed'); }}>
                  <p className="text-sm">{reportItem?.contact_name} · {reportItem?.listing_title || reportItem?.vehicle_type}</p>
                  <label className="block text-sm" htmlFor="expert-report">گزارش کارشناسی</label>
                  <Textarea id="expert-report" value={report} onChange={(event) => setReport(event.target.value)} maxLength={5000} required disabled={Boolean(actionId)} className="min-h-36" />
                  <label className="block space-y-2 text-sm">عکس‌ها و پیوست‌های گزارش (اختیاری)
                    <Input type="file" aria-label="پیوست گزارش کارشناسی" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={Boolean(actionId)} onChange={event => {
                      const files = Array.from(event.target.files || []);
                      if (files.length > 5 || files.some(file => file.size > 5 * 1024 * 1024)) { setReportError('حداکثر ۵ فایل، هر فایل حداکثر ۵ مگابایت.'); event.target.value = ''; setReportFiles([]); return; }
                      setReportFiles(files); setReportError('');
                    }} />
                  </label><p className="text-xs text-muted-foreground">JPG، PNG، WebP یا PDF؛ حداکثر ۵ فایل، هرکدام ۵ مگابایت. فقط متقاضی، کارشناس مسئول و مدیر دسترسی دارند.</p>
                  {reportFiles.map((file, index) => <p className="break-all text-xs" key={index}>{file.name}</p>)}
                  {reportError && <p role="alert" className="text-sm text-red-700">{reportError}</p>}
                  <div className="flex flex-wrap gap-2"><Button type="submit" disabled={Boolean(actionId) || !report.trim()}>{actionId ? 'در حال ثبت…' : 'ثبت گزارش و تکمیل'}</Button><Button type="button" variant="outline" disabled={Boolean(actionId)} onClick={() => setReportItem(null)}>انصراف</Button></div>
                </form>
              </DialogContent>
            </Dialog>
            {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}<Button size="sm" variant="outline" className="mr-2" disabled={loading || Boolean(actionId)} onClick={() => void load(pageUrl)}>تلاش دوباره</Button></div>}
            {loading && items.length === 0 && <div className="flex justify-center items-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" />در حال دریافت...</div>}
            {!loading && !error && items.length === 0 && <div className="p-10 text-center"><CheckCircle className="size-12 text-emerald-500 mx-auto mb-3" /><p className="font-medium">مأموریتی با این وضعیت وجود ندارد</p></div>}
            {items.map((item) => (
              <div key={item.id} className="rounded-xl border p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{item.service_type_label}</p><Badge variant="outline" className={statusColors[item.status]}>{item.status_label}</Badge><Badge variant="secondary">اولویت {item.priority_label}</Badge></div>
                    <p className="text-sm mt-2">{item.contact_name} · <span dir="ltr">{item.contact_phone}</span></p>
                    <p className="text-sm text-muted-foreground mt-1">{item.listing_title || item.vehicle_type}</p>
                    {item.details && <p className="text-xs text-muted-foreground mt-2 leading-6 whitespace-pre-wrap break-words">{item.details}</p>}
                    {item.expert_note && <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">گزارش کارشناس: {item.expert_note}</p>}
                    <p className="mt-2 break-all text-xs text-muted-foreground">کد پیگیری: {item.id}</p>
                    <ReportAttachments requestId={item.id} files={item.report_attachments} />
                    {item.scheduled_for && <p className="text-xs text-cyan-700 mt-2 flex items-center gap-1"><Clock className="size-3.5" />{new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.scheduled_for))}</p>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    {(item.status === 'assigned' || (item.status === 'reviewing' && item.assigned_expert !== null)) && <Button disabled={Boolean(actionId) || loading} onClick={() => void changeStatus(item, 'in_progress')}>{actionId === item.id ? <Loader2 className="size-4 animate-spin" /> : <PlayCircle className="size-4" />}شروع</Button>}
                    {item.status === 'in_progress' && <Button className="bg-emerald-600 hover:bg-emerald-700" disabled={Boolean(actionId) || loading} onClick={() => { setReportItem(item); setReport(item.expert_note); setReportFiles([]); setReportError(''); }}>{actionId === item.id ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle className="size-4" />}ثبت گزارش و تکمیل</Button>}
                  </div>
                </div>
              </div>
            ))}
            {(previousUrl || nextUrl) && <nav aria-label="صفحه‌بندی مأموریت‌ها" className="flex justify-center gap-3 pt-2">
              <Button variant="outline" disabled={!previousUrl || loading || Boolean(actionId)} onClick={() => void load(previousUrl)}>قبلی</Button>
              <Button variant="outline" disabled={!nextUrl || loading || Boolean(actionId)} onClick={() => void load(nextUrl)}>بعدی</Button>
            </nav>}
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="referral"><ReferralTab /></TabsContent>
      <TabsContent value="settings">
        <Card className="mt-6">
          <CardHeader><CardTitle className="text-lg">پروفایل شخصی کارشناس</CardTitle></CardHeader>
          <CardContent><ProfileSettingsForm /></CardContent>
        </Card>
      </TabsContent>
    </RoleDashboard>
  );
}
