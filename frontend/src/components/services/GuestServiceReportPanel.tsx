'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { requestGuestReportOtp, verifyGuestReportOtp, downloadGuestReport, type GuestReportGrant } from '@/lib/guest-service-report-api';
import type { ReportAttachment } from '@/lib/service-request-api';

const dateTime = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' });

export function GuestServiceReportPanel({ requestId, phone }: { requestId: string; phone: string }) {
  const [challenge, setChallenge] = useState<{ expiresAt: number; resendAt: number } | null>(null);
  const [grant, setGrant] = useState<GuestReportGrant | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  useEffect(() => {
    if (!challenge || grant) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [challenge, grant]);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => {
      active.current?.abort(); active.current = null;
      setBusy(null); setGrant(null); setChallenge(null); setOtp('');
      setError('دسترسی موقت گزارش پایان یافت. شمارهٔ ثبت‌شده را دوباره تأیید کنید.');
    }, Math.max(0, grant.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [grant]);

  async function run(name: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(name); setError('');
    try { await operation(controller.signal); }
    catch (reason) {
      if (!controller.signal.aborted) {
        if (reason instanceof ApiError && [401, 403, 404].includes(reason.status)) {
          setGrant(null); setChallenge(null); setOtp('');
        }
        setError(reason instanceof Error ? reason.message : 'دریافت گزارش انجام نشد.');
      }
    } finally {
      if (active.current === controller) { active.current = null; setBusy(null); }
    }
  }

  function sendOtp() {
    return run('otp', async signal => {
      const timing = await requestGuestReportOtp(requestId, phone, signal);
      if (signal.aborted) return;
      const timestamp = Date.now(); setNow(timestamp); setOtp('');
      setChallenge({ expiresAt: timestamp + timing.expires_in * 1000, resendAt: timestamp + timing.resend_in * 1000 });
    });
  }
  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run('verify', async signal => {
      const verified = await verifyGuestReportOtp(requestId, phone, otp.trim(), signal);
      if (!signal.aborted) { setGrant(verified); setOtp(''); }
    });
  }
  function download(file?: ReportAttachment) {
    if (!grant) return;
    void run(file?.id || 'report', signal => downloadGuestReport(requestId, grant.token, file, signal));
  }
  function closeReport() {
    active.current?.abort(); active.current = null;
    setBusy(null); setGrant(null); setChallenge(null); setOtp(''); setError('');
  }

  const resend = challenge ? Math.max(0, Math.ceil((challenge.resendAt - now) / 1000)) : 0;
  return <section aria-label="گزارش نهایی درخواست" className="space-y-4 rounded-xl border border-[#E7E3DC] p-4 sm:p-5">
    <h3 className="font-bold text-[#183B56]">گزارش نهایی و پیوست‌ها</h3>
    {!grant ? <>
      <p className="text-sm leading-7 text-muted-foreground">برای دریافت گزارش این درخواست، شمارهٔ موبایل ثبت‌شده را با کد پیامکی تأیید کنید.</p>
      <Button type="button" variant="outline" disabled={busy !== null || resend > 0} onClick={() => void sendOtp()}>
        {busy === 'otp' ? 'در حال ارسال کد…' : challenge ? `ارسال دوباره کد${resend > 0 ? ` (${resend.toLocaleString('fa-IR')})` : ''}` : 'دریافت کد تأیید گزارش'}
      </Button>
      {challenge && <form onSubmit={verify} className="space-y-3" aria-busy={busy === 'verify'}>
        <Label htmlFor="guest-report-otp">کد تأیید پیامکی گزارش</Label>
        <Input id="guest-report-otp" inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} required value={otp} onChange={event => setOtp(event.target.value.replace(/[^0-9۰-۹٠-٩]/g, ''))} disabled={busy !== null} dir="ltr" />
        <Button type="submit" disabled={busy !== null || otp.length !== 6 || now >= challenge.expiresAt}>{busy === 'verify' ? 'در حال تأیید…' : 'تأیید و مشاهده گزارش'}</Button>
        {now >= challenge.expiresAt && <p className="text-sm text-muted-foreground">زمان کد پایان یافته است. کد تازه دریافت کنید.</p>}
      </form>}
    </> : <div className="space-y-4 text-sm">
      <p role="status" className="leading-7 text-muted-foreground">دسترسی موقت فعال است. پس از پایان این زمان یا بستن گزارش، تأیید دوباره لازم است.</p>
      <dl className="space-y-2"><div><dt className="inline font-medium">خدمت: </dt><dd className="inline">{grant.report.service_type_label}</dd></div>
        {grant.report.vehicle_type && <div><dt className="inline font-medium">خودرو: </dt><dd className="inline break-words">{grant.report.vehicle_type}</dd></div>}
        {grant.report.assigned_expert_name && <div><dt className="inline font-medium">کارشناس: </dt><dd className="inline">{grant.report.assigned_expert_name}</dd></div>}
        {grant.report.completed_at && <div><dt className="inline font-medium">تاریخ تکمیل: </dt><dd className="inline">{dateTime.format(new Date(grant.report.completed_at))}</dd></div>}
      </dl>
      {grant.report.expert_note && <div className="space-y-2"><h4 className="font-semibold">نتیجهٔ کارشناسی</h4><p className="whitespace-pre-wrap break-words leading-7">{grant.report.expert_note}</p></div>}
      {grant.report.admin_note && <div className="space-y-2"><h4 className="font-semibold">توضیح پشتیبانی</h4><p className="whitespace-pre-wrap break-words leading-7">{grant.report.admin_note}</p></div>}
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy !== null} onClick={() => download()}>{busy === 'report' ? 'در حال دریافت…' : 'دانلود گزارش نهایی (متن)'}</Button>
        <Button type="button" variant="outline" onClick={closeReport}>بستن گزارش</Button></div>
      {grant.report.report_attachments.length > 0 && <div className="space-y-2"><h4 className="font-semibold">پیوست‌های گزارش</h4><div className="flex flex-wrap gap-2">{grant.report.report_attachments.map(file => <Button key={file.id} type="button" variant="outline" disabled={busy !== null} className="h-auto max-w-full whitespace-normal break-all text-start" onClick={() => download(file)}>{busy === file.id ? 'در حال دریافت…' : `دریافت ${file.original_name}`}</Button>)}</div></div>}
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
