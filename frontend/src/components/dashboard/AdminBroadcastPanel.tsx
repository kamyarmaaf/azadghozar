"use client";
import { useBrowserValue } from '@/hooks/use-browser-value';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useMemo, useRef, useState } from 'react';
import { operations, type Page } from '@/lib/operations-api';
import { useAuth } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface Broadcast {
  id: number; title: string; status: string; status_label: string;
  audience_count: number; delivered_count: number; last_error: string; created_at: string;
}
export function AdminBroadcastPanel() {
  const userId = useAuth(state => state.currentUser?.id);
  const storageKey = `azadgozar-broadcast-draft:${userId}`;
  const [title, setTitle] = useState('');
  const draft = useRef<{ title: string; key: string | null }>({ title: '', key: null });
  const [confirm, setConfirm] = useState(false);
  const [audience, setAudience] = useState<number | null>(null);
  const previewController = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [items, setItems] = useState<Broadcast[]>([]);
  const [page, setPage] = useState(1);
  const [next, setNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [revision, setRevision] = useState(0);
  const savedDraft = useBrowserValue(() => { try { return sessionStorage.getItem(storageKey) || ''; } catch { return ''; } }, '');
  const storedDraft = useMemo(() => {
    try { const saved = JSON.parse(savedDraft || 'null'); if (saved && typeof saved.title === 'string' && saved.title.length <= 250) return { title: saved.title, key: typeof saved.key === 'string' ? saved.key : null }; } catch { /* Optional persistence. */ }
    return { title: '', key: null };
  }, [savedDraft]);
  if (useInputsChanged([storedDraft])) {
      setTitle(storedDraft.title);
  }
  useEffect(() => { draft.current = storedDraft; }, [storedDraft]);
  useEffect(() => () => previewController.current?.abort(), []);
  function saveDraft() {
    try { sessionStorage.setItem(storageKey, JSON.stringify(draft.current)); } catch { /* Optional draft persistence. */ }
  }
  if (useInputsChanged([page, revision])) {
      setLoading(true);
      setListError('');
  }
  useEffect(() => {
    const controller = new AbortController();

    void operations<Page<Broadcast>>(`notification-broadcasts/?page=${page}`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setItems(data.results); setNext(Boolean(data.next)); }
    }).catch(failure => {
      if (!controller.signal.aborted) setListError(failure instanceof Error ? failure.message : 'دریافت سابقه انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);
  const pending = items.some(item => item.status === 'queued' || item.status === 'sending');
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') setRevision(value => value + 1); }, 5000);
    return () => window.clearInterval(timer);
  }, [pending]);
  async function preview() {
    if (!title.trim() || busy.current) return;
    setError(''); setMessage(''); setAudience(null);
    previewController.current?.abort();
    const controller = new AbortController(); previewController.current = controller;
    setConfirm(true);
    try {
      const data = await operations<{ active_users: number }>('notification-broadcasts/audience/', { signal: controller.signal });
      if (!controller.signal.aborted) setAudience(data.active_users);
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'دریافت مخاطبان انجام نشد.'); }
  }
  async function send(retryId?: number) {
    if (busy.current) return;
    busy.current = true; setSending(true); setError(''); setMessage('');
    try {
      if (retryId) await operations<Broadcast>(`notification-broadcasts/${retryId}/retry/`, { method: 'POST' });
      else {
        const text = title.trim();
        if (draft.current.title !== text || !draft.current.key) draft.current = { title: text, key: crypto.randomUUID() };
        saveDraft();
        await operations<Broadcast>('notification-broadcasts/', {
          method: 'POST', body: JSON.stringify({ title: text, request_key: draft.current.key }),
        });
        setTitle(''); draft.current = { title: '', key: null }; saveDraft();
      }
      setConfirm(false); if (!retryId) setPage(1);
      setMessage('درخواست ارسال ثبت شد؛ وضعیت نهایی را در سابقه ارسال‌ها ببینید.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'ثبت ارسال انجام نشد؛ دوباره تلاش کنید.'); }
    finally { busy.current = false; setSending(false); setRevision(value => value + 1); }
  }
  return <section aria-label="مدیریت اعلان همگانی" className="space-y-6">
    <Card><CardHeader><CardTitle>ارسال اعلان همگانی</CardTitle></CardHeader><CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">اعلان در صندوق داخل سایت همه کاربران فعال قرار می‌گیرد. ارسال پیامک، ایمیل یا اعلان مرورگر انجام نمی‌شود.</p>
      <label className="block space-y-2"><span>متن اعلان</span><Textarea aria-label="متن اعلان" maxLength={250} value={title} disabled={sending || confirm} onChange={event => {
        setTitle(event.target.value); draft.current = { title: event.target.value, key: null }; saveDraft(); setError(''); setMessage('');
      }} rows={4} /><span className="text-xs text-muted-foreground">{title.length.toLocaleString('fa-IR')} از ۲۵۰ نویسه</span></label>
      <Button disabled={!title.trim() || sending} onClick={() => void preview()}>پیش‌نمایش و ارسال</Button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>سابقه ارسال‌ها</CardTitle></CardHeader><CardContent className="space-y-4">
      <Button size="sm" variant="outline" disabled={loading} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی سابقه</Button>
      {listError && <p role="alert" className="text-sm text-red-700">{listError}</p>}
      {loading && <p role="status">در حال دریافت سابقه…</p>}
      {!loading && !listError && !items.length && <p className="text-sm">هنوز اعلانی ارسال نشده است.</p>}
      {!listError && items.map(item => <article key={item.id} className="space-y-2 rounded-lg border p-4 text-sm">
        <p className="whitespace-pre-wrap break-words font-medium">{item.title}</p>
        <p>وضعیت: {item.status_label} · اعلان ایجادشده: {item.delivered_count.toLocaleString('fa-IR')} · مخاطبان هنگام ثبت: {item.audience_count.toLocaleString('fa-IR')}</p>
        <time>{new Date(item.created_at).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}</time>
        {item.last_error && <p className="text-red-700">{item.last_error}</p>}
        {item.status === 'failed' && <Button size="sm" variant="outline" disabled={sending} onClick={() => void send(item.id)}>ادامه ارسال</Button>}
      </article>)}
      <nav aria-label="صفحه‌بندی سابقه ارسال" className="flex items-center justify-between gap-3">
        <Button variant="outline" disabled={page === 1 || loading} onClick={() => { setItems([]); setPage(value => value - 1); }}>قبلی</Button>
        <span className="text-sm">صفحه {page.toLocaleString('fa-IR')}</span>
        <Button variant="outline" disabled={!next || loading || Boolean(listError)} onClick={() => { setItems([]); setPage(value => value + 1); }}>بعدی</Button>
      </nav>
    </CardContent></Card>
    <Dialog open={confirm} onOpenChange={value => { if (!sending) { setConfirm(value); if (!value) previewController.current?.abort(); } }}>
      <DialogContent dir="rtl"><DialogHeader><DialogTitle>تأیید ارسال اعلان همگانی</DialogTitle><DialogDescription>مخاطبان، همه حساب‌های فعال هستند. فقط حساب‌های موجود هنگام ثبت ارسال بررسی می‌شوند؛ تعداد نهایی با تغییر وضعیت حساب‌ها ممکن است متفاوت باشد.</DialogDescription></DialogHeader>
        <p className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/30 p-4">{title.trim()}</p>
        <p>{audience === null ? 'در حال دریافت تعداد مخاطبان…' : `تعداد کاربران فعال: ${audience.toLocaleString('fa-IR')}`}</p>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-3"><Button disabled={sending || audience === null || audience === 0} onClick={() => void send()}>{sending ? 'در حال ثبت…' : 'تأیید و ارسال به همه'}</Button><Button variant="outline" disabled={sending} onClick={() => { setConfirm(false); previewController.current?.abort(); }}>انصراف</Button></div>
      </DialogContent>
    </Dialog>
  </section>;
}
