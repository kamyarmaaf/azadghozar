"use client";
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { operations, type Page } from '@/lib/operations-api';
import { useAuth } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

type Campaign = { id: number; subject: string; status: string; status_label: string; audience_count: number;
  sent_count: number; skipped_count: number; uncertain_count: number; last_error: string; created_at: string; can_resume: boolean };
type Readiness = { ready: boolean; issues: string[]; active_subscribers: number };
type Draft = { subject: string; body: string; key: string | null };
const empty: Draft = { subject: '', body: '', key: null };
export function AdminNewsletterPanel() {
  const userId = useAuth(s => s.currentUser?.id);
  const storageKey = `azadgozar-newsletter:${userId}`;
  const [draft, setDraft] = useState<Draft>(empty);
  const draftRef = useRef<Draft>(empty);
  const [items, setItems] = useState<Campaign[]>([]);
  const [ready, setReady] = useState<Readiness | null>(null);
  const [page, setPage] = useState(1);
  const [next, setNext] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  function save(value: Draft) {
    draftRef.current = value; setDraft(value);
    try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* Draft persistence is optional. */ }
  }
  useEffect(() => {
    mounted.current = true;
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (value && typeof value.subject === 'string' && typeof value.body === 'string' && value.subject.length <= 180 && value.body.length <= 20000) {
        draftRef.current = { subject: value.subject, body: value.body, key: typeof value.key === 'string' ? value.key : null };
        setDraft(draftRef.current);
      }
    } catch { /* Ignore corrupt drafts. */ }
    return () => { mounted.current = false; };
  }, [storageKey]);
  if (useInputsChanged([page, revision])) {
      setLoading(true);
      setListError('');
  }
  useEffect(() => {
    const controller = new AbortController();

    void Promise.all([
      operations<Page<Campaign>>(`newsletter-campaigns/?page=${page}`, { signal: controller.signal }),
      operations<Readiness>('newsletter-campaigns/readiness/', { signal: controller.signal }),
    ]).then(([history, configuration]) => {
      if (!controller.signal.aborted) { setItems(history.results); setNext(Boolean(history.next)); setReady(configuration); }
    }).catch(failure => { if (!controller.signal.aborted) setListError(failure instanceof Error ? failure.message : 'دریافت اطلاعات انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);
  const pending = items.some(item => item.status === 'queued' || item.status === 'sending');
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setRevision(n => n + 1); }, 10000);
    return () => window.clearInterval(timer);
  }, [pending]);
  async function send(resumeId?: number) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try {
      if (resumeId) await operations(`newsletter-campaigns/${resumeId}/resume/`, { method: 'POST' });
      else {
        const value = { ...draftRef.current, subject: draftRef.current.subject.trim(), body: draftRef.current.body.trim() };
        if (!value.key) value.key = crypto.randomUUID();
        save(value);
        await operations('newsletter-campaigns/', { method: 'POST', body: JSON.stringify({ subject: value.subject, body: value.body, request_key: value.key }) });
        // Clear the persisted draft even if the admin left the tab during the request.
        try { if (JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.key === value.key) sessionStorage.removeItem(storageKey); } catch { /* Optional storage. */ }
        if (mounted.current) { draftRef.current = empty; setDraft(empty); setPage(1); }
      }
      if (mounted.current) { setConfirm(false); setMessage('درخواست در صف ثبت شد؛ نتیجه را در سابقه ارسال‌ها ببینید.'); }
    } catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'ثبت ارسال انجام نشد.'); }
    finally { lock.current = false; if (mounted.current) { setBusy(false); setRevision(n => n + 1); } }
  }
  return <section aria-label="مدیریت خبرنامه" className="space-y-6">
    <Card><CardHeader><CardTitle>ارسال خبرنامه ایمیلی</CardTitle></CardHeader><CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">فقط اعضای فعال خبرنامه مخاطب هستند. هر ایمیل لینک لغو عضویت دارد.</p>
      {ready && <div role="status" className="rounded-xl border p-3 text-sm space-y-2">
        <p>{ready.ready ? 'تنظیمات ارسال آماده است' : 'ارسال ایمیل هنوز آماده نیست'} · {ready.active_subscribers.toLocaleString('fa-IR')} عضو فعال</p>
        {ready.issues.map(issue => <p key={issue}>{issue}</p>)}
      </div>}
      <label className="block space-y-2"><span>موضوع ایمیل</span><Input aria-label="موضوع ایمیل" maxLength={180} value={draft.subject} disabled={busy || confirm}
        onChange={event => save({ ...draft, subject: event.target.value.replace(/[\r\n]/g, ''), key: null })} /></label>
      <label className="block space-y-2"><span>متن خبرنامه</span><Textarea aria-label="متن خبرنامه" rows={8} maxLength={20000} value={draft.body} disabled={busy || confirm}
        onChange={event => save({ ...draft, body: event.target.value, key: null })} /></label>
      <p className="text-xs text-muted-foreground">متن ساده با قالب فارسی ارسال می‌شود. کد HTML اجرا نمی‌شود.</p>
      <Button disabled={busy || !ready?.ready || !ready.active_subscribers || !draft.subject.trim() || !draft.body.trim()} onClick={() => setConfirm(true)}>پیش‌نمایش و ارسال</Button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>سابقه ارسال خبرنامه</CardTitle></CardHeader><CardContent className="space-y-4">
      <p className="text-xs text-muted-foreground">«پذیرفته شده» یعنی پذیرش توسط سرور ایمیل؛ تحویل به صندوق یا بازشدن ایمیل را تضمین نمی‌کند. موارد نامشخص خودکار دوباره ارسال نمی‌شوند.</p>
      {listError && <div role="alert">{listError}<Button variant="outline" onClick={() => setRevision(n => n + 1)}>تلاش مجدد</Button></div>}
      {loading && <p role="status">در حال دریافت...</p>}
      {!loading && !listError && !items.length && <p>هنوز خبرنامه‌ای ارسال نشده است.</p>}
      {items.map(item => <article key={item.id} className="rounded-xl border p-4 space-y-2 min-w-0">
        <h3 className="font-semibold break-words">{item.subject}</h3>
        <p className="text-sm">{item.status_label} · {new Date(item.created_at).toLocaleString('fa-IR')}</p>
        <p className="text-sm">اعضای فعال هنگام ثبت: {item.audience_count.toLocaleString('fa-IR')} · پذیرفته شده: {item.sent_count.toLocaleString('fa-IR')} · ارسال‌نشده: {item.skipped_count.toLocaleString('fa-IR')} · نامشخص: {item.uncertain_count.toLocaleString('fa-IR')}</p>
        {item.last_error && <p className="text-sm text-red-700">{item.last_error}</p>}
        {item.can_resume && <Button variant="outline" disabled={busy || !ready?.ready} onClick={() => void send(item.id)}>ادامه مخاطبان پردازش‌نشده</Button>}
      </article>)}
      <div className="flex items-center justify-between gap-2"><Button variant="outline" disabled={loading || busy || page === 1} onClick={() => setPage(n => n - 1)}>قبلی</Button>
        <span>صفحه {page.toLocaleString('fa-IR')}</span><Button variant="outline" disabled={loading || busy || !next} onClick={() => setPage(n => n + 1)}>بعدی</Button></div>
    </CardContent></Card>
    <Dialog open={confirm} onOpenChange={value => { if (!busy) setConfirm(value); }}><DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>پیش‌نمایش خبرنامه</DialogTitle><DialogDescription>ارسال به اعضای فعال خبرنامه؛ حدود {ready?.active_subscribers.toLocaleString('fa-IR')} مخاطب.</DialogDescription></DialogHeader>
      <h3 className="font-bold break-words">{draft.subject}</h3><p className="whitespace-pre-wrap break-words max-h-60 overflow-y-auto">{draft.body}</p>
      <p className="text-sm text-muted-foreground">لینک اختصاصی لغو عضویت در انتهای هر ایمیل قرار می‌گیرد.</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex gap-2"><Button disabled={busy} onClick={() => void send()}>{busy ? 'در حال ثبت...' : 'تأیید و ارسال خبرنامه'}</Button><Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>بازگشت</Button></div>
    </DialogContent></Dialog>
  </section>;
}
