'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { getAuthSessionVersion } from '@/lib/api';
import type { AuthUser } from '@/lib/account-api';
import { cancelPhoneChange, latinDigits, phoneChangeMessage, readPhoneChange, sendPhoneChangeCode, startPhoneChange, verifyPhoneChangeCode, type PhoneChange, type PhoneChangeStage } from '@/lib/phone-change-api';
import { useAuth } from '@/stores/auth';

export function PhoneNumberChangeButton({ currentUser }: { currentUser: AuthUser }) {
  const confirm = useAuth(state => state.confirmPhoneChange);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [record, setRecord] = useState<PhoneChange | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const current = useRef<PhoneChange | null>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  const finalizing = useRef(false);
  const [isFinalizing, setFinalizing] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const openedSession = useRef('');

  const publish = useCallback((value: PhoneChange | null) => { current.current = value; setRecord(value); setNow(Date.now()); }, []);
  const dismiss = useCallback((cancel = true) => {
    if (finalizing.current) return;
    const pending = current.current;
    generation.current += 1; controller.current?.abort(); lock.current = false;
    setBusy(false); setOpen(false); setCode(''); setError(''); publish(null);
    if (cancel && pending && ['current', 'new'].includes(pending.stage)) void cancelPhoneChange(pending.id).catch(() => {});
  }, [publish]);
  useEffect(() => () => { generation.current += 1; controller.current?.abort(); }, []);
  useEffect(() => {
    if (!open) return;
    if (openedSession.current !== getAuthSessionVersion() && !finalizing.current) { dismiss(false); return; }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, currentUser, dismiss]);

  async function run(operation: (signal: AbortSignal, active: () => boolean) => Promise<void>, recover = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    const attempt = ++generation.current, version = getAuthSessionVersion();
    const control = new AbortController(); controller.current = control;
    const active = () => generation.current === attempt && !control.signal.aborted && version === getAuthSessionVersion();
    try { await operation(control.signal, active); }
    catch (failure) {
      if (active()) {
        setError(phoneChangeMessage(failure));
        if (recover && current.current) {
          try { const value = await readPhoneChange(current.current.id, control.signal); if (active()) publish(value); } catch { /* Keep the error and allow explicit status recovery. */ }
        }
      }
      if (generation.current === attempt && version !== getAuthSessionVersion()) {
        finalizing.current = false; setFinalizing(false); dismiss(false); void useAuth.getState().refreshSession();
      }
    } finally {
      if (generation.current === attempt) { finalizing.current = false; setFinalizing(false); lock.current = false; setBusy(false); }
    }
  }

  async function send(value: PhoneChange, signal: AbortSignal, active: () => boolean) {
    if (!['current', 'new'].includes(value.stage)) return;
    const sent = await sendPhoneChangeCode(value.id, value.stage as PhoneChangeStage, signal);
    if (active()) { publish(sent); setCode(''); }
  }

  const expired = record && (Date.parse(record.expires_at) <= now || !['current', 'new'].includes(record.stage));
  const wait = record?.resend_at ? Math.max(0, Math.ceil((Date.parse(record.resend_at) - now) / 1000)) : 0;
  const codeValid = record?.otp_expires_at && Date.parse(record.otp_expires_at) > now;
  const stageLabel = record?.stage === 'current' ? 'شماره فعلی' : 'شماره جدید';

  return <Dialog open={open} onOpenChange={value => {
    if (!value) dismiss();
    else { generation.current += 1; openedSession.current = getAuthSessionVersion(); setPhone(''); publish(null); setCode(''); setError(''); setOpen(true); }
  }}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm" className="w-fit gap-2"><Phone className="size-3.5" />{currentUser.phoneNumber ? 'تغییر شماره موبایل' : 'ثبت شماره موبایل'}</Button></DialogTrigger>
    <DialogContent dir="rtl" className="max-h-[90svh] overflow-y-auto sm:max-w-md" showCloseButton={!busy || !isFinalizing}>
      <DialogHeader className="text-right sm:text-right"><DialogTitle>تأیید و تغییر شماره موبایل</DialogTitle><DialogDescription>
        {currentUser.phoneNumber ? 'ابتدا شمارهٔ فعلی و سپس شمارهٔ جدید با کد پیامکی تأیید می‌شوند.' : 'شمارهٔ جدید را با کد پیامکی تأیید کنید.'} شماره تا پایان تأیید تغییر نمی‌کند.
      </DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); event.stopPropagation(); void run(async (signal, active) => {
        if (!record) {
          const value = await startPhoneChange(phone, signal);
          if (!active()) return;
          publish(value); await send(value, signal, active);
        } else if (record.stage === 'current') {
          const value = await verifyPhoneChangeCode(record.id, 'current', code, signal);
          if (!active()) return;
          publish(value); setCode(''); await send(value, signal, active);
        } else if (record.stage === 'new') {
          finalizing.current = true; setFinalizing(true);
          await confirm(record.id, code, signal);
          if (signal.aborted || useAuth.getState().currentUser?.id !== currentUser.id) return;
          finalizing.current = false; setFinalizing(false); dismiss(false);
          toast.success('شماره موبایل با موفقیت تغییر کرد. نشست‌های قبلی سایت بسته شدند.');
        }
      }, true); }}>
        {!record ? <div className="space-y-2"><Label htmlFor="new-account-phone">شماره موبایل جدید</Label><Input id="new-account-phone" dir="ltr" inputMode="tel" autoComplete="tel" maxLength={20} value={phone} onChange={event => setPhone(event.target.value)} placeholder="09123456789" disabled={busy} /></div> : <>
          <div className="space-y-2 rounded-xl border bg-muted/30 p-3 text-sm">
            {record.old_phone && <p className="flex justify-between gap-3"><span>شماره فعلی</span><b dir="ltr">{record.old_phone}</b></p>}
            <p className="flex justify-between gap-3"><span>شماره جدید</span><b dir="ltr">{record.new_phone}</b></p>
          </div>
          {expired ? <p role="status" className="text-sm text-amber-700">اعتبار درخواست تمام شده است؛ دوباره شروع کنید.</p> : <>
            <p className="text-sm font-medium">تأیید {stageLabel}</p>
            <p className="text-xs leading-6 text-muted-foreground">کد فقط برای همین درخواست معتبر است. پس از ثبت نهایی، شمارهٔ جدید برای ورود استفاده می‌شود.</p>
            {codeValid ? <div className="space-y-2"><Label htmlFor="phone-change-code">کد تأیید {stageLabel}</Label><Input id="phone-change-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(latinDigits(event.target.value))} disabled={busy} /></div> : <p role="status" className="text-sm text-muted-foreground">برای این مرحله کد جدید دریافت کنید.</p>}
            <Button type="button" variant="outline" disabled={busy || wait > 0} onClick={() => void run((signal, active) => send(record, signal, active), true)}>
              {wait > 0 ? `ارسال دوباره تا ${new Intl.NumberFormat('fa-IR').format(wait)} ثانیه` : 'ارسال کد جدید'}
            </Button>
          </>}
        </>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm leading-6 text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {!expired && <Button type="submit" disabled={busy || (record ? !codeValid || code.length !== 6 : !phone.trim())}>{busy && <Loader2 className="size-4 animate-spin" />}{!record ? 'ارسال کد تأیید' : record.stage === 'current' ? 'تأیید شماره فعلی' : 'ثبت شماره جدید'}</Button>}
          {record && <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async (_signal, active) => { try { await cancelPhoneChange(record.id); } catch (failure) { if (!expired) throw failure; } if (active()) { publish(null); setCode(''); } })}>{expired ? 'شروع دوباره' : 'ویرایش شماره'}</Button>}
          {record && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(async (signal, active) => { const value = await readPhoneChange(record.id, signal); if (active()) publish(value); })}>بررسی وضعیت</Button>}
          <Button type="button" variant="ghost" disabled={busy && isFinalizing} onClick={() => dismiss()}>بستن</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
