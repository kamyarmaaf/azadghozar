'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { trackServiceRequest, type ServiceRequestTrackingResult } from '@/lib/service-request-api';
import { GuestServiceReportPanel } from './GuestServiceReportPanel';

const dateTime = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' });

export function ServiceRequestTrackingForm({ initialCode = '', initialPhone = '' }) {
  const [code, setCode] = useState(initialCode);
  const [phone, setPhone] = useState(initialPhone);
  const [result, setResult] = useState<ServiceRequestTrackingResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError('');
    setResult(null);
    setLoading(true);
    try {
      const match = await trackServiceRequest(code.trim(), phone.trim(), controller.signal);
      if (!controller.signal.aborted) setResult(match);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'پیگیری درخواست انجام نشد.');
    } finally {
      if (!controller.signal.aborted) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <Card className="gap-4 border-[#E7E3DC] p-5 shadow-card sm:p-6" aria-labelledby="service-tracking-title">
      <h2 id="service-tracking-title" className="text-lg font-bold text-[#183B56]">پیگیری درخواست</h2>
      <p className="text-sm leading-7 text-muted-foreground">کد پیگیری و همان شمارهٔ موبایلی را وارد کنید که هنگام ثبت درخواست دادید.</p>
      <form onSubmit={handleSubmit} aria-busy={loading} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="service-tracking-code">کد پیگیری</Label>
            <Input id="service-tracking-code" required minLength={8} maxLength={36} value={code} onChange={(event) => { setCode(event.target.value.trim()); setResult(null); setError(''); }} dir="ltr" className="font-mono" disabled={loading} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="service-tracking-phone">شماره موبایل ثبت‌شده</Label>
            <Input id="service-tracking-phone" required type="tel" autoComplete="tel" maxLength={20} value={phone} onChange={(event) => { setPhone(event.target.value); setResult(null); setError(''); }} dir="ltr" disabled={loading} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={loading} className="bg-[#183B56] text-white hover:bg-[#2C526D]">
          {loading ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Search className="size-4" />}
          {loading ? 'در حال بررسی…' : 'مشاهده وضعیت'}
        </Button>
      </form>
      {result && (
        <div role="status" className="space-y-2 rounded-xl border border-[#E7E3DC] bg-[#F7F5F0] p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{result.service_type_label}</strong>
            <Badge variant="secondary">{result.status_label}</Badge>
          </div>
          <p className="break-all">کد پیگیری <bdi className="font-mono" dir="ltr">{result.id}</bdi></p>
          <p>تاریخ ثبت درخواست {dateTime.format(new Date(result.created_at))}</p>
          {result.scheduled_for && <p>زمان هماهنگ‌شده {dateTime.format(new Date(result.scheduled_for))}</p>}
          {result.admin_note?.trim() && (
            <section aria-label="توضیح پشتیبانی" className="space-y-2 rounded-lg border border-[#E7E3DC] bg-white p-4">
              <h3 className="font-semibold text-[#183B56]">توضیح پشتیبانی</h3>
              <p className="whitespace-pre-wrap break-words leading-7">{result.admin_note}</p>
            </section>
          )}
          <p>آخرین به‌روزرسانی {dateTime.format(new Date(result.updated_at))}</p>
        </div>
      )}
      {result?.status === 'completed' && (result.report_available
        ? result.guest_report_allowed
          ? <GuestServiceReportPanel key={`${result.id}:${phone}`} requestId={result.id} phone={phone.trim()} />
          : <p className="text-sm leading-7 text-muted-foreground">گزارش و پیوست‌های این درخواست در پنل حساب ثبت‌کننده قابل دریافت است.</p>
        : <p className="text-sm leading-7 text-muted-foreground">درخواست تکمیل شده، اما هنوز گزارش یا پیوستی برای دریافت ثبت نشده است.</p>)}
    </Card>
  );
}
