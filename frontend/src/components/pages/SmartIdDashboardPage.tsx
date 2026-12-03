'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useDashboardSection } from '@/hooks/use-dashboard-section';

import { useEffect, useState } from 'react';
import { Car, CheckCircle2, ClipboardCheck, FileSearch, Loader2, ShieldCheck, Settings } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RoleDashboard } from '@/components/dashboard/RoleDashboard';
import { ProfileSettingsForm } from '@/components/dashboard/ProfileSettingsForm';
import { ReferralTab } from '@/components/dashboard/ReferralTab';
import { TabsContent } from '@/components/ui/tabs';
import { DashboardError, DashboardHeader, DashboardStats } from '@/components/dashboard/DashboardLayout';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import { fetchVehicleListings, type PublicListingSummary } from '@/lib/listing-api';
import { toPersianNumber } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import { Input } from '@/components/ui/input';
import { OperatorRecords } from '@/components/smart-vehicle/OperatorRecords';
import { PrivatePager } from '@/components/smart-vehicle/OperatorAccess';
import type { PaginatedListingSummaries } from '@/lib/listing-api';
import { ApiError } from '@/lib/api';

export function SmartIdDashboardPage() {
  const user = useAuth(state => state.currentUser);
  if (user?.role !== 'smart_id_operator') return <div className="mx-auto max-w-2xl p-8 text-center"><ShieldCheck className="mx-auto mb-3 size-10" /><h1 className="font-bold">دسترسی اپراتور لازم است</h1></div>;
  return <SmartIdContents key={user.id} />;
}
function SmartIdContents() {
  const currentUser = useAuth((state) => state.currentUser);
  const navigateTo = useNavigation((state) => state.navigateTo);
  const [tab, setTab] = useDashboardSection('smart-id-dashboard');
  const { summary, loading: summaryLoading, error: summaryError, reload } = useDashboardSummary(0, tab === 'queue');
  const [revision, setRevision] = useState(0);
  const [queue, setQueue] = useState<PublicListingSummary[]>([]);
  const [filter, setFilter] = useState({ page: 1, q: '' });
  const [pageData, setPageData] = useState<PaginatedListingSummaries | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  if (useInputsChanged([tab, revision, filter])) {
      if (!(tab !== 'queue')) {
          setLoading(true);
          setQueue([]);
          setPageData(null);
          setError('');
      }
  }
  useEffect(() => {
    if (tab !== 'queue') return;
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      fetchVehicleListings({ inspected: false, page: filter.page, q: filter.q.trim(), pageSize: 25, summary: true, signal: controller.signal })
        .then((page) => {
          if (controller.signal.aborted) return;
          setQueue(page.results);
          setPageData(page);
          setError('');
        })
        .catch((requestError) => {
          if (!controller.signal.aborted) {
            if (requestError instanceof ApiError && requestError.status === 404 && filter.page > 1) setFilter(f => ({ ...f, page: 1 }));
            else setError(requestError instanceof Error ? requestError.message : 'دریافت صف خودروها انجام نشد.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tab, revision, filter]);

  if (currentUser?.role !== 'smart_id_operator') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <Card><CardContent className="py-12 text-center"><ShieldCheck className="mx-auto mb-3 size-12 text-teal-600" /><h1 className="text-lg font-bold">دسترسی اپراتور لازم است</h1><p className="mt-2 text-sm text-muted-foreground">این صفحه فقط برای اپراتور شناسنامه هوشمند خودرو قابل مشاهده است.</p></CardContent></Card>
      </div>
    );
  }

  const metrics = summary?.metrics ?? {};
  const stats = [
    { label: 'خودروهای فعال', value: metrics.active_listing_count, icon: Car, color: 'bg-blue-50 text-blue-600' },
    { label: 'دارای تأیید بازرسی', value: metrics.inspected_listing_count, icon: CheckCircle2, color: 'bg-emerald-50 text-emerald-600' },
    { label: 'فاقد تأیید بازرسی', value: metrics.uninspected_listing_count, icon: FileSearch, color: 'bg-amber-50 text-amber-700' },
    { label: 'درخواست بازرسی باز', value: metrics.inspection_waiting_count, icon: ClipboardCheck, color: 'bg-violet-50 text-violet-600' },
  ];

  return (
    <RoleDashboard title="پنل اپراتور شناسنامه" sections={[
      { value: 'queue', label: 'صف پایش بازرسی', icon: ClipboardCheck },
      { value: 'records', label: 'مدیریت شناسنامه‌ها', icon: FileSearch },
      { value: 'referral', label: 'امتیازها و مزایا', icon: CheckCircle2 },
      { value: 'settings', label: 'پروفایل و تنظیمات', icon: Settings },
    ]} value={tab} onChange={setTab} intro={
        <DashboardHeader title="پنل شناسنامه هوشمند" subtitle={`${currentUser.name}؛ پایش وضعیت بازرسی خودروهای فعال`} avatar={currentUser.avatar} badge="اپراتور" />
    }>
      <TabsContent value="queue">
        <DashboardError message={summaryError || error} onRetry={() => { if (summaryError) reload(); if (error) setRevision((value) => value + 1); }} />
        <DashboardStats items={stats} loading={summaryLoading} />
        <Card>
          <CardContent className="p-0">
            <div className="space-y-3 border-b p-5"><h2 className="font-bold">خودروهای فعال فاقد تأیید بازرسی</h2><p className="text-xs leading-6 text-muted-foreground">فهرست عمومی آگهی‌ها · حداکثر ۲۵ خودرو در صفحه. مشاهده آگهی، اجازه دسترسی به پرونده خصوصی مالک نیست.</p><Input aria-label="جست‌وجوی صف خودروها" placeholder="جست‌وجوی خودرو" maxLength={100} className="sm:max-w-sm" value={filter.q} onChange={e => { setLoading(true); setQueue([]); setFilter({ page: 1, q: e.target.value }); }} /><Button size="sm" variant="outline" onClick={() => setRevision(v => v + 1)}>به‌روزرسانی صف</Button></div>
            {loading ? (
              <div className="flex items-center justify-center gap-2 p-12 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" />در حال دریافت صف...</div>
            ) : error ? <p role="alert" className="p-6 text-sm text-red-700">دریافت صف انجام نشد؛ دوباره تلاش کنید.</p> : queue.length === 0 ? (
              <div className="p-12 text-center text-sm text-muted-foreground"><CheckCircle2 className="mx-auto mb-2 size-10 text-emerald-500" />خودرویی با این شرایط پیدا نشد.</div>
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead className="text-right">خودرو</TableHead><TableHead className="text-right">سال</TableHead><TableHead className="text-right">شهر</TableHead><TableHead className="text-right">نوع پلاک</TableHead><TableHead className="text-right">عملیات</TableHead></TableRow></TableHeader>
                <TableBody>{queue.map((item) => <TableRow key={item.id}><TableCell className="font-medium">{item.brand_name} {item.model_name} {item.trim_name}</TableCell><TableCell>{toPersianNumber(item.production_year)}</TableCell><TableCell>{item.city}</TableCell><TableCell><Badge variant="outline">{item.plate_type_label}</Badge></TableCell><TableCell><Button size="sm" variant="outline" onClick={() => navigateTo('vehicle-details', { vehicleId: item.id })}>بررسی اطلاعات</Button></TableCell></TableRow>)}</TableBody>
              </Table>
            )}
            <PrivatePager page={filter.page} data={pageData} loading={loading} onPage={page => setFilter(f => ({ ...f, page }))} />
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="records">{tab === 'records' && <OperatorRecords operatorId={currentUser.id} />}</TabsContent>
      <TabsContent value="referral"><ReferralTab /></TabsContent>
      <TabsContent value="settings"><Card><CardContent className="p-5"><ProfileSettingsForm /></CardContent></Card></TabsContent>
    </RoleDashboard>
  );
}
