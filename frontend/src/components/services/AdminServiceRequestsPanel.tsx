'use client';

import { useCallback, useState } from 'react';
import { CheckCircle, Loader2, RefreshCw, Search, XCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  fetchAdminServiceRequests,
  fetchExpertOptions,
  updateAdminServiceRequest,
  type ServiceRequestRecord,
  type ServiceRequestStatus,
  type ServiceRequestType,
} from '@/lib/service-request-api';
import { useCursorPage } from '@/hooks/use-cursor-page';

const statuses: Array<{ value: '' | ServiceRequestStatus; label: string }> = [
  { value: '', label: 'همه وضعیت‌ها' },
  { value: 'new', label: 'جدید' },
  { value: 'reviewing', label: 'در حال بررسی' },
  { value: 'assigned', label: 'ارجاع‌شده' },
  { value: 'in_progress', label: 'در حال انجام' },
  { value: 'completed', label: 'تکمیل‌شده' },
  { value: 'cancelled', label: 'لغوشده' },
];

const serviceTypes: Array<{ value: '' | ServiceRequestType; label: string }> = [
  { value: '', label: 'همه خدمات' },
  { value: 'inspection', label: 'بازرسی' },
  { value: 'transfer', label: 'انتقال مالکیت' },
  { value: 'transport', label: 'حمل‌ونقل' },
  { value: 'consultation', label: 'مشاوره' },
  { value: 'document_check', label: 'استعلام مدارک' },
  { value: 'status_check', label: 'استعلام وضعیت' },
  { value: 'buy_assist', label: 'همراهی خرید' },
  { value: 'sell_assist', label: 'همراهی فروش' },
];

const statusColors: Record<ServiceRequestStatus, string> = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  reviewing: 'bg-amber-50 text-amber-700 border-amber-200',
  assigned: 'bg-violet-50 text-violet-700 border-violet-200',
  in_progress: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

export function AdminServiceRequestsPanel() {
  const [selectedStatus, setSelectedStatus] = useState<'' | ServiceRequestStatus>('new');
  const [selectedType, setSelectedType] = useState<'' | ServiceRequestType>('');
  const [query, setQuery] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const fetchRequests = useCallback((url: string | null, signal: AbortSignal) => fetchAdminServiceRequests({
    status: selectedStatus || undefined, serviceType: selectedType || undefined,
    query, nextUrl: url, signal,
  }), [query, selectedStatus, selectedType]);
  const page = useCursorPage(fetchRequests, true, 250);
  const { items, setItems, loading } = page;
  const fetchExperts = useCallback((url: string | null, signal: AbortSignal) => fetchExpertOptions(url, signal), []);
  const expertPage = useCursorPage(fetchExperts);
  const experts = expertPage.items;
  const selected = items.find((item) => item.id === selectedId);
  const resetFilters = () => { page.reset(); setSelectedId(null); setError(''); };
  const pageError = error || page.error;

  const updateItem = async (
    item: ServiceRequestRecord,
    changes: Parameters<typeof updateAdminServiceRequest>[1],
  ) => {
    if (loading || actionId !== null) return;
    setActionId(item.id);
    try {
      const updated = await updateAdminServiceRequest(item.id, changes);
      setItems((current) => current.map((record) => record.id === item.id ? updated : record));
      setError('');
      if (selectedStatus && updated.status !== selectedStatus) { setSelectedId(null); page.reload(); }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'به‌روزرسانی درخواست انجام نشد.');
    } finally {
      setActionId(null);
    }
  };

  return (
    <Card>
      <Dialog open={selectedId !== null} onOpenChange={(open) => { if (!open && actionId === null) setSelectedId(null); }}>
        <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>جزئیات درخواست خدمات</DialogTitle><DialogDescription>توضیح پشتیبانی برای متقاضی قابل مشاهده است.</DialogDescription></DialogHeader>
          {selected && <div className="space-y-4 text-sm">
            <p>کد پیگیری: <span dir="ltr">{selected.id}</span></p>
            <p>{selected.service_type_label} · {selected.status_label}</p>
            <p>متقاضی: {selected.contact_name} · <span dir="ltr">{selected.contact_phone}</span></p>
            <p>خودرو: {selected.listing_title || selected.vehicle_type}</p>
            <p className="whitespace-pre-wrap break-words">شرح درخواست: {selected.details || 'ثبت نشده'}</p>
            <p>کارشناس: {selected.assigned_expert_name || 'تعیین نشده'}</p>
            <p>نوبت: {selected.scheduled_for ? new Date(selected.scheduled_for).toLocaleString('fa-IR') : 'تعیین نشده'}</p>
            <p className="whitespace-pre-wrap break-words">گزارش کارشناس: {selected.expert_note || 'ثبت نشده'}</p>
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void updateItem(selected, { adminNote: note }); }}>
              <label htmlFor="service-admin-note">توضیح پشتیبانی برای متقاضی</label>
              <Textarea id="service-admin-note" rows={4} maxLength={3000} value={note} onChange={(event) => setNote(event.target.value)} disabled={loading || actionId !== null} />
              {error && <p role="alert" className="text-red-700">{error}</p>}
              <Button type="submit" disabled={loading || actionId !== null || note === selected.admin_note}>{actionId ? 'در حال ثبت...' : 'ذخیره توضیح'}</Button>
            </form>
          </div>}
        </DialogContent>
      </Dialog>
      <CardHeader>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <CardTitle className="text-lg">مدیریت درخواست‌های خدمات</CardTitle>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative">
              <Search className="absolute right-3 top-2.5 size-4 text-muted-foreground" />
              <Input value={query} onChange={(event) => { resetFilters(); setQuery(event.target.value); }} placeholder="نام یا موبایل" className="pr-9" />
            </div>
            <select value={selectedType} aria-label="فیلتر نوع خدمت" onChange={(event) => { resetFilters(); setSelectedType(event.target.value as '' | ServiceRequestType); }} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">
              {serviceTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <select value={selectedStatus} aria-label="فیلتر وضعیت خدمت" onChange={(event) => { resetFilters(); setSelectedStatus(event.target.value as '' | ServiceRequestStatus); }} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">
              {statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {(expertPage.next || expertPage.previous || expertPage.error) && <div className="m-4 space-y-2 text-sm">
          {expertPage.error && <p role="alert" className="text-red-700">{expertPage.error}<Button variant="outline" disabled={expertPage.loading} onClick={expertPage.reload}>تلاش دوباره برای کارشناسان</Button></p>}
          <nav aria-label="صفحه‌بندی کارشناسان" className="flex flex-wrap items-center gap-2"><span>فهرست کارشناسان</span><Button variant="outline" disabled={expertPage.loading || !expertPage.previous || actionId !== null} onClick={() => expertPage.changePage(expertPage.previous)}>قبلی</Button><Button variant="outline" disabled={expertPage.loading || !expertPage.next || actionId !== null} onClick={() => expertPage.changePage(expertPage.next)}>بعدی</Button></nav>
        </div>}
        {pageError && <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{pageError}<Button variant="outline" size="sm" onClick={() => { setError(''); page.reload(); }}>تلاش دوباره</Button></div>}
        {loading && items.length === 0 && <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" />در حال دریافت...</div>}
        {!loading && !pageError && items.length === 0 && <div className="p-10 text-center"><CheckCircle className="size-12 text-emerald-500 mx-auto mb-3" /><p className="font-medium">درخواستی با این فیلتر وجود ندارد</p></div>}
        {items.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="text-right">خدمت و متقاضی</TableHead><TableHead className="text-right">خودرو</TableHead><TableHead className="text-right">وضعیت</TableHead><TableHead className="text-right">کارشناس</TableHead><TableHead className="text-right">عملیات</TableHead></TableRow></TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell><p className="font-medium text-sm">{item.service_type_label}</p><p className="text-xs text-muted-foreground mt-1">{item.contact_name} · <span dir="ltr">{item.contact_phone}</span></p><p className="text-[11px] text-muted-foreground mt-1">{new Intl.DateTimeFormat('fa-IR').format(new Date(item.created_at))}</p></TableCell>
                    <TableCell><p className="text-sm">{item.listing_title || item.vehicle_type}</p><p className="max-w-56 truncate text-xs text-muted-foreground mt-1" title={item.details}>{item.details || 'بدون توضیح'}</p></TableCell>
                    <TableCell><Badge variant="outline" className={statusColors[item.status]}>{item.status_label}</Badge><p className="text-[11px] text-muted-foreground mt-1">اولویت {item.priority_label}</p></TableCell>
                    <TableCell>
                      <select
                        aria-label={`انتخاب کارشناس برای ${item.contact_name}`}
                        value={item.assigned_expert ?? ''}
                        disabled={loading || expertPage.loading || actionId !== null || ['completed', 'cancelled'].includes(item.status)}
                        onChange={(event) => event.target.value && void updateItem(item, { assignedExpert: Number(event.target.value) })}
                        className="h-8 max-w-44 rounded-md border border-input bg-transparent px-2 text-xs"
                      >
                        <option value="">انتخاب کارشناس</option>
                        {item.assigned_expert && !experts.some((expert) => expert.id === item.assigned_expert) && <option value={item.assigned_expert}>{item.assigned_expert_name}</option>}
                        {experts.map((expert) => <option key={expert.id} value={expert.id}>{expert.name}</option>)}
                      </select>
                    </TableCell>
                    <TableCell>
                      <form className="mb-2 flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); const value = new FormData(event.currentTarget).get('schedule'); if (value) void updateItem(item, { scheduledFor: new Date(String(value)).toISOString() }); }}>
                        <Input name="schedule" type="datetime-local" aria-label="زمان نوبت کارشناس" required disabled={loading || actionId !== null || !item.assigned_expert || ['completed', 'cancelled'].includes(item.status)} className="w-48" />
                        <Button size="sm" type="submit" disabled={loading || actionId !== null || !item.assigned_expert || ['completed', 'cancelled'].includes(item.status)}>ثبت نوبت</Button>
                        {item.scheduled_for && <p className="text-xs w-full">نوبت فعلی: {new Date(item.scheduled_for).toLocaleString('fa-IR')}</p>}
                      </form>
                      <div className="flex flex-wrap items-center gap-1">
                        <Button size="sm" variant="outline" disabled={loading} onClick={() => { setSelectedId(item.id); setNote(item.admin_note); setError(''); }}>مشاهده و توضیحات</Button>
                        {item.status === 'new' && <Button size="sm" variant="outline" disabled={loading || actionId !== null} onClick={() => void updateItem(item, { status: 'reviewing' })}>{actionId === item.id ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}بررسی</Button>}
                        {!['completed', 'cancelled'].includes(item.status) && <Button size="sm" variant="ghost" className="text-red-600" disabled={loading || actionId !== null} onClick={() => void updateItem(item, { status: 'cancelled' })}><XCircle className="size-3.5" />لغو</Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <nav aria-label="صفحه‌بندی خدمات" className="flex flex-wrap justify-center gap-3 border-t p-4"><Button variant="outline" disabled={loading || !page.previous || actionId !== null} onClick={() => { setSelectedId(null); page.changePage(page.previous); }}>قبلی</Button><Button variant="outline" disabled={loading || !page.next || actionId !== null} onClick={() => { setSelectedId(null); page.changePage(page.next); }}>بعدی</Button></nav>
      </CardContent>
    </Card>
  );
}

