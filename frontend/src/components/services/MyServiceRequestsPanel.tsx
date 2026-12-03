'use client';
import { ReportAttachments } from './ReportAttachments';

import { useCallback, useState } from 'react';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  fetchMyServiceRequests,
  serviceRequestNames,
  type ServiceRequestType,
} from '@/lib/service-request-api';
import { useCursorPage } from '@/hooks/use-cursor-page';

const statusColors: Record<string, string> = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  reviewing: 'bg-amber-50 text-amber-700 border-amber-200',
  assigned: 'bg-violet-50 text-violet-700 border-violet-200',
  in_progress: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

export function MyServiceRequestsPanel() {
  const [serviceType, setServiceType] = useState<ServiceRequestType | ''>('');
  const fetchPage = useCallback((url: string | null, signal: AbortSignal) =>
    fetchMyServiceRequests({ serviceType: serviceType || undefined, nextUrl: url, signal }), [serviceType]);
  const page = useCursorPage(fetchPage);
  const { items, loading, error } = page;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          نوع خدمت
          <select value={serviceType} onChange={(event) => { page.reset(); setServiceType(event.target.value as ServiceRequestType | ''); }} className="rounded-lg border bg-background px-3 py-2 text-sm">
            <option value="">همه خدمات</option>
            {Object.entries(serviceRequestNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <Button variant="outline" disabled={loading} onClick={page.reload}>به‌روزرسانی وضعیت</Button>
      </div>
      {loading && <div role="status" className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="size-5 motion-safe:animate-spin" />در حال دریافت درخواست‌ها…</div>}
      {!loading && !error && items.length === 0 && <Card><CardContent className="p-8 text-center"><ClipboardCheck className="mx-auto mb-3 size-10 text-muted-foreground" /><p className="font-medium">درخواستی برای این فیلتر پیدا نشد.</p></CardContent></Card>}
      {items.map((item) => (
        <Card key={item.id}>
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{item.service_type_label}</p>
                <Badge variant="outline" className={statusColors[item.status]}>{item.status_label}</Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{item.vehicle_type} · کد پیگیری <bdi dir="ltr" className="select-all break-all font-mono">{item.id}</bdi></p>
              {item.listing_title && <p className="text-sm mt-2">آگهی: {item.listing_title}</p>}
              {item.scheduled_for && <p className="text-sm mt-2">نوبت هماهنگ‌شده: {new Date(item.scheduled_for).toLocaleString('fa-IR')}</p>}
              {item.admin_note && <p className="text-sm mt-2 whitespace-pre-wrap">توضیح پشتیبانی: {item.admin_note}</p>}
              {item.expert_note && <p className="text-sm mt-2 whitespace-pre-wrap">گزارش کارشناس: {item.expert_note}</p>}
              <ReportAttachments requestId={item.id} files={item.report_attachments} />
              {item.assigned_expert_name && <p className="text-xs text-muted-foreground mt-1">کارشناس: {item.assigned_expert_name}</p>}
            </div>
            <p className="text-xs text-muted-foreground">{new Intl.DateTimeFormat('fa-IR').format(new Date(item.created_at))}</p>
          </CardContent>
        </Card>
      ))}
      {error && <div role="alert" className="text-sm text-red-700">{error}<Button size="sm" variant="outline" className="mr-3" onClick={page.reload}>تلاش دوباره</Button></div>}
      {(page.previous || page.next) && <nav aria-label="صفحه‌بندی درخواست‌های خدمات" className="flex justify-center gap-3">
        <Button variant="outline" disabled={loading || !page.previous} onClick={() => page.changePage(page.previous)}>قبلی</Button>
        <Button variant="outline" disabled={loading || !page.next} onClick={() => page.changePage(page.next)}>بعدی</Button>
      </nav>}
    </div>
  );
}

