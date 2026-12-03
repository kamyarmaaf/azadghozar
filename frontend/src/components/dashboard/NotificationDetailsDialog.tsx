'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { operations } from '@/lib/operations-api';
import { buildPageUrl } from '@/lib/routes';
import type { ServiceRequestRecord } from '@/lib/service-request-api';
import type { Notice } from '@/stores/notifications';

interface NoticeDetails extends Notice {
  body: string;
  service_request: ServiceRequestRecord | null;
}

const dateTime = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran',
});

export function NotificationDetailsDialog({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const [details, setDetails] = useState<NoticeDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  if (useInputsChanged([notice.id, revision])) {
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();


    void operations<NoticeDetails>(`notifications/${notice.id}/`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setDetails(result); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'جزئیات اعلان دریافت نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [notice.id, revision]);
  const request = details?.service_request;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto rounded-2xl sm:max-w-xl">
        <DialogHeader className="text-start">
          <DialogTitle className="pl-6 leading-8">جزئیات اعلان</DialogTitle>
          <DialogDescription>{dateTime.format(new Date(notice.created_at))}</DialogDescription>
        </DialogHeader>
        <h2 className="whitespace-pre-wrap break-words text-base font-semibold leading-8">{notice.title}</h2>
        {loading && <p role="status" className="text-sm text-muted-foreground">در حال دریافت جزئیات…</p>}
        {error && <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{error}</p>
          <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button>
        </div>}
        {!loading && !error && details && (
          <>
            {details.body && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted p-4 text-sm leading-7">{details.body}</p>}
            {request && <section aria-label="درخواست مرتبط با اعلان" className="space-y-3 rounded-xl border p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <h3 className="font-bold">{request.service_type_label}</h3>
                <Badge variant="secondary">{request.status_label}</Badge>
              </div>
              <p>کد پیگیری <bdi dir="ltr" className="select-all break-all font-mono">{request.id}</bdi></p>
              <p>خودرو {request.listing_title || request.vehicle_type}</p>
              {request.details && <div><h4 className="mb-1 font-semibold">شرح درخواست</h4><p className="whitespace-pre-wrap break-words leading-7">{request.details}</p></div>}
              {request.scheduled_for && <p>نوبت هماهنگ‌شده {dateTime.format(new Date(request.scheduled_for))}</p>}
              {request.assigned_expert_name && <p>کارشناس {request.assigned_expert_name}</p>}
              {request.admin_note && <div className="space-y-1 rounded-lg bg-muted p-3"><h4 className="font-semibold">توضیح پشتیبانی</h4><p className="whitespace-pre-wrap break-words leading-7">{request.admin_note}</p></div>}
              {request.expert_note && <div className="space-y-1 rounded-lg bg-muted p-3"><h4 className="font-semibold">گزارش کارشناس</h4><p className="whitespace-pre-wrap break-words leading-7">{request.expert_note}</p></div>}
              <p className="text-xs text-muted-foreground">آخرین وضعیت درخواست در {dateTime.format(new Date(request.updated_at))}</p>
            </section>}
            {details.auction_id && <Button asChild><a href={buildPageUrl('auction-detail', { auctionId: details.auction_id })}>مشاهدهٔ مزایده</a></Button>}
            {details.listing_id && <Button asChild><a href={buildPageUrl('vehicle-details', { vehicleId: details.listing_id })}>مشاهده آگهی خودرو</a></Button>}
            {!details.body && !request && !details.auction_id && <p className="text-sm text-muted-foreground">برای این اعلان جزئیات بیشتری ثبت نشده است.</p>}
          </>
        )}
        <Button type="button" variant="outline" onClick={onClose}>بستن</Button>
      </DialogContent>
    </Dialog>
  );
}
