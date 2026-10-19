'use client';

import { useEffect, useState } from 'react';
import { fetchAdminBusinessDetail, type BusinessProfile } from '@/lib/business-api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function AdminBusinessDetailsDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const [business, setBusiness] = useState<BusinessProfile | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetchAdminBusinessDetail(id, controller.signal).then((result) => {
      if (!controller.signal.aborted) setBusiness(result);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'دریافت اطلاعات انجام نشد.');
    });
    return () => controller.abort();
  }, [id, attempt]);
  const fields: [string, string | number | null | undefined][] = business ? [
    ['نام کسب‌وکار', business.name], ['شناسه', business.id],
    ['نوع', business.kind === 'agency' ? 'نمایندگی' : 'نمایشگاه'],
    ['تلفن', business.phone], ['استان', business.province], ['شهر', business.city],
    ['آدرس', business.address], ['کد پستی', business.postal_code],
    ['شناسه ملی', business.national_id], ['سال تأسیس', business.established_year],
    ['وب‌سایت', business.website], ['ساعات کاری', business.working_hours],
    ...(business.kind === 'gallery' ? [
      ['شماره پروانه کسب', business.license_number], ['مرجع صدور', business.license_issuer],
      ['تاریخ اعتبار پروانه', business.license_expires_at],
    ] as [string, string | null | undefined][] : [
      ['شماره ثبت شرکت', business.company_registration_number], ['کد اقتصادی', business.economic_code],
      ['نماینده قانونی', business.authorized_representative_name],
      ['شماره مجوز واردات', business.import_license_number], ['مرجع صدور مجوز', business.import_license_issuer],
      ['تاریخ اعتبار مجوز', business.import_license_expires_at], ['کارت بازرگانی', business.business_card_number],
      ['برندهای وارداتی', business.represented_brands?.join('، ')],
    ] as [string, string | null | undefined][]),
    ['معرفی', business.description], ['توضیح مدیریت', business.verification_note],
  ] : [];
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>جزئیات {business?.name || 'کسب‌وکار'}</DialogTitle>
        <DialogDescription>اطلاعات و مشخصات مدارک ثبت‌شده توسط صاحب کسب‌وکار</DialogDescription>
      </DialogHeader>
      {error ? <div className="space-y-3"><p role="alert" className="text-red-700">{error}</p><Button onClick={() => { setError(''); setAttempt((value) => value + 1); }}>تلاش دوباره</Button></div>
        : !business ? <p role="status">در حال دریافت اطلاعات...</p>
        : <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">{fields.map(([label, value]) => <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-7">{value === null || value === undefined || value === '' ? 'ثبت نشده' : value}</dd>
        </div>)}</dl>}
      <Button variant="outline" onClick={onClose}>بستن</Button>
    </DialogContent>
  </Dialog>;
}
