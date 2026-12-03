'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { getAuthSessionVersion } from '@/lib/api';
import { adminSupportAction, fetchAdminSupport, fetchAdminSupportDetail, supportStatusLabels, type AdminSupportConversation, type SupportChatHistory } from '@/lib/support-chat-api';

const date = (value: string) => new Date(value).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' });
type Detail = AdminSupportConversation & SupportChatHistory;

function SupportConversationDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [beforeId, setBeforeId] = useState<number>();
  const [revision, setRevision] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const actionLock = useRef(false);
  const session = getAuthSessionVersion();
  const alive = useRef(true);
  const scrollArea = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  if (useInputsChanged([id, beforeId, revision, refresh, session])) {
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();

    void fetchAdminSupportDetail(id, { beforeId, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && session === getAuthSessionVersion()) setDetail(result);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'گفتگو دریافت نشد.');
    });
    return () => controller.abort();
  }, [id, beforeId, revision, refresh, session]);

  useEffect(() => {
    if (beforeId || detail?.status === 'closed') return;
    const timer = window.setInterval(() => {
      if (!actionLock.current && document.visibilityState === 'visible') setRefresh(value => value + 1);
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [beforeId, detail?.status]);

  const lastMessageId = detail?.messages.at(-1)?.id;
  useEffect(() => { if (!beforeId && scrollArea.current) scrollArea.current.scrollTop = scrollArea.current.scrollHeight; }, [lastMessageId, beforeId]);

  async function act(action: 'reply' | 'close') {
    if (actionLock.current || session !== getAuthSessionVersion()) return;
    actionLock.current = true; setSaving(true); setError('');
    try {
      await adminSupportAction(id, action, action === 'reply' ? { text: text.trim() } : { closing_note: note.trim() });
      if (!alive.current || session !== getAuthSessionVersion()) return;
      setText(''); setNote(''); setClosing(false); setBeforeId(undefined);
      setRevision(value => value + 1); onChanged();
    } catch (reason) {
      if (alive.current && session === getAuthSessionVersion()) { setError(reason instanceof Error ? reason.message : 'ثبت انجام نشد.'); setRevision(value => value + 1); }
    } finally { actionLock.current = false; if (alive.current) setSaving(false); }
  }

  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <DialogContent dir="rtl" className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl">
      <DialogHeader><DialogTitle>گفتگوی پشتیبانی · {detail?.name || 'در حال دریافت'}</DialogTitle><DialogDescription>{detail ? `${supportStatusLabels[detail.status]} · ${detail.phone || 'بدون شماره تماس'}` : 'پیام‌های واقعی کاربر و پشتیبان'}</DialogDescription></DialogHeader>
      {error && <div role="alert" className="shrink-0 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}<Button variant="outline" size="sm" className="mr-2" onClick={() => setRevision(value => value + 1)}>تلاش دوباره</Button></div>}
      {!detail && !error && <p role="status">در حال دریافت گفتگو…</p>}
      {detail && <>
        <div className="flex shrink-0 flex-wrap gap-2 text-xs"><span>شروع: {date(detail.created_at)}</span><span>شناسه: <bdi>{id.slice(0, 8)}</bdi></span></div>
        <div ref={scrollArea} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain rounded-xl border bg-[#faf8f5] p-3" style={{ minHeight: '10rem' }}>
          {detail.has_older && <Button variant="outline" size="sm" disabled={saving} onClick={() => setBeforeId(detail.messages[0]?.id)}>پیام‌های قبلی</Button>}
          {beforeId && <Button variant="outline" size="sm" onClick={() => setBeforeId(undefined)}>آخرین پیام‌ها</Button>}
          {!detail.messages.length && <p className="text-sm text-muted-foreground">هنوز پیامی ثبت نشده است.</p>}
          {detail.messages.map(message => <article key={message.id} className={`w-fit max-w-[90%] rounded-xl p-3 text-sm ${message.sender === 'user' ? 'ml-auto bg-white' : message.sender === 'support' ? 'mr-auto bg-[#183b56] text-white' : 'mr-auto bg-[#e7e3dc]'}`}>
            <p className="mb-1 text-xs opacity-70">{message.sender === 'user' ? 'کاربر' : message.sender === 'support' ? 'پشتیبان' : 'دستیار خودکار'} · {date(message.created_at)}</p><p className="whitespace-pre-wrap break-words">{message.text}</p>
          </article>)}
        </div>
        {detail.status === 'closed' ? <div className="shrink-0 rounded-xl bg-muted p-3 text-sm"><p className="font-bold">گفتگو پایان یافته است{detail.closed_at ? ` · ${date(detail.closed_at)}` : ''}</p>{detail.closing_note && <p className="mt-2 whitespace-pre-wrap break-words">{detail.closing_note}</p>}</div>
          : closing ? <div className="shrink-0 space-y-2"><label htmlFor="support-close-note" className="text-sm">نتیجه رسیدگی (اختیاری؛ برای کاربر نمایش داده می‌شود)</label><Textarea id="support-close-note" maxLength={1000} value={note} disabled={saving} onChange={event => setNote(event.target.value)} /><div className="flex gap-2"><Button disabled={saving} onClick={() => void act('close')}>تأیید پایان گفتگو</Button><Button variant="outline" disabled={saving} onClick={() => setClosing(false)}>انصراف</Button></div></div>
          : <form className="shrink-0 space-y-2" onSubmit={event => { event.preventDefault(); void act('reply'); }}><label className="text-sm" htmlFor="support-staff-reply">پاسخ پشتیبان</label><Textarea id="support-staff-reply" value={text} onChange={event => setText(event.target.value)} required maxLength={2000} disabled={saving} /><div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving || !text.trim()}>{saving ? 'در حال ثبت…' : 'ارسال پاسخ'}</Button><Button type="button" variant="outline" disabled={saving} onClick={() => setClosing(true)}>بستن گفتگو</Button></div><p className="text-xs text-muted-foreground">ارسال پاسخ، گفتگو را به حالت رسیدگی انسانی می‌برد و پاسخ خودکار متوقف می‌ماند.</p></form>}
      </>}
    </DialogContent>
  </Dialog>;
}

export function AdminSupportPanel() {
  const [items, setItems] = useState<AdminSupportConversation[]>([]);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [next, setNext] = useState(false);
  const [status, setStatus] = useState('waiting');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const session = getAuthSessionVersion();
  if (useInputsChanged([page, status, query, revision, session])) {
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchAdminSupport(page, status, query, controller.signal).then(result => {
        if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
        setItems(result.results); setCount(result.count); setNext(Boolean(result.next));
      }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'فهرست دریافت نشد.'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, query ? 300 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [page, status, query, revision, session]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible' && !selected) setRevision(value => value + 1); }, 20_000);
    return () => window.clearInterval(timer);
  }, [selected]);
  return <section dir="rtl" className="space-y-4 rounded-2xl border bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">صندوق پشتیبانی آنلاین</h2><Button variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>تازه‌سازی</Button></div>
    <div className="flex flex-wrap gap-2"><Input className="sm:max-w-xs" aria-label="جستجوی نام یا موبایل گفتگو" placeholder="نام یا شماره موبایل" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} /><select aria-label="وضعیت گفتگو" className="h-10 rounded-lg border bg-white px-3 text-sm" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="">همه گفتگوها</option>{Object.entries(supportStatusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {loading ? <p role="status">در حال دریافت گفتگوها…</p> : !error && <div className="divide-y">{!items.length && <p className="py-8 text-center text-sm text-muted-foreground">گفتگویی با این فیلتر وجود ندارد.</p>}{items.map(item => <button key={item.public_id} type="button" onClick={() => setSelected(item.public_id)} className="block w-full space-y-2 py-4 text-right hover:bg-muted/30"><span className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>{item.name}</strong><span className="rounded-full bg-muted px-2 py-1 text-xs">{supportStatusLabels[item.status]}</span></span><span className="block truncate text-sm text-muted-foreground">{item.last_text || 'بدون پیام'}</span><span className="block text-xs text-muted-foreground"><bdi>{item.phone}</bdi> · {date(item.updated_at)} · مشاهده گفتگو</span></button>)}</div>}
    <nav aria-label="صفحه‌بندی گفتگوهای پشتیبانی" className="flex items-center justify-center gap-3"><Button variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>قبلی</Button><span className="text-xs">صفحه {page.toLocaleString('fa-IR')} · {count.toLocaleString('fa-IR')} گفتگو</span><Button variant="outline" size="sm" disabled={loading || !next} onClick={() => setPage(value => value + 1)}>بعدی</Button></nav>
    {selected && <SupportConversationDialog key={selected} id={selected} onClose={() => setSelected(null)} onChanged={() => setRevision(value => value + 1)} />}
  </section>;
}
