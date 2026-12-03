'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/stores/auth';
import { getAuthSessionVersion } from '@/lib/api';
import { latinDigits, phoneChangeMessage } from '@/lib/phone-change-api';
import { downloadPersonalData, privacyApi, privacyStatuses, type PrivacyKind, type PrivacyPage, type PrivacyRequest } from '@/lib/privacy-api';

const date = (value: string) => new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const kindLabel = (kind: PrivacyKind) => kind === 'export' ? 'دریافت اطلاعات شخصی' : 'درخواست حذف حساب';
const cancellable = (item: PrivacyRequest) => ['verifying', 'pending', 'reviewing', 'approved', 'ready'].includes(item.status);
const panel = 'min-w-0 rounded-2xl border bg-white p-4 sm:p-6';

function RequestDetails({ item }: { item: PrivacyRequest }) {
  return <div className="space-y-3 text-sm leading-7">
    <p><b>{kindLabel(item.kind)}</b> · {item.status_label}</p>
    <p className="break-all" dir="ltr">{item.tracking_code}</p>
    <p>ثبت: {date(item.created_at)}</p>
    {item.expires_at && <p>اعتبار تأیید / دریافت: {date(item.expires_at)}</p>}
    {item.downloaded_at && <p>آخرین دریافت: {date(item.downloaded_at)}</p>}
    {item.reason && <p className="whitespace-pre-wrap break-words">توضیح شما: {item.reason}</p>}
    {item.reply && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/40 p-3">پاسخ پشتیبانی: {item.reply}</p>}
    {item.kind === 'deletion' && <p className="text-muted-foreground">تأیید درخواست به معنی اجرای حذف نیست. تا پایان بررسی، حساب فعال می‌ماند و درخواست قابل لغو است. تسویه تعهدات و وضعیت سوابق مالی، مزایده و طرف‌های دیگر باید جداگانه بررسی شوند.</p>}
    {item.events && <ol aria-label="تاریخچه درخواست" className="space-y-2 border-r pr-3">{item.events.map((event, i) => <li key={i} className="break-words"><b>{privacyStatuses[event.status]}</b><span className="mr-2 text-xs text-muted-foreground">{date(event.created_at)}</span><p className="whitespace-pre-wrap">{event.message}</p></li>)}</ol>}
  </div>;
}

function Pager({ page, data, busy, change }: { page: number; data: PrivacyPage | null; busy: boolean; change: (page: number) => void }) {
  return <div className="flex flex-wrap items-center justify-center gap-3 text-sm"><Button type="button" variant="outline" disabled={busy || !data?.previous} onClick={() => change(page - 1)}>قبلی</Button><span>صفحه {new Intl.NumberFormat('fa-IR').format(page)}</span><Button type="button" variant="outline" disabled={busy || !data?.next} onClick={() => change(page + 1)}>بعدی</Button></div>;
}

export function PrivacyPanel() {
  const user = useAuth(state => state.currentUser);
  return user ? <PrivacyContent key={`${user.id}:${getAuthSessionVersion()}`} /> : null;
}

function PrivacyContent() {
  const [page, setPage] = useState(1), [revision, reload] = useState(0);
  const [data, setData] = useState<PrivacyPage | null>(null), [loading, setLoading] = useState(false), [listError, setListError] = useState('');
  const [open, setOpen] = useState(false), [kind, setKind] = useState<PrivacyKind>('export'), [reason, setReason] = useState(''), [confirmed, setConfirmed] = useState(false);
  const [item, setItem] = useState<PrivacyRequest | null>(null), [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [now, setNow] = useState(Date.now);
  const [detailId, setDetailId] = useState('');
  const key = useRef(''), generation = useRef(0), controller = useRef<AbortController | null>(null), lock = useRef(false);
  const session = getAuthSessionVersion();
  if (useInputsChanged([page, revision])) {
      setLoading(true);
      setListError('');
      setData(null);
  }
  useEffect(() => {
    const abort = new AbortController();
    privacyApi.list(page, abort.signal).then(result => { if (!abort.signal.aborted) setData(result); }).catch(failure => { if (!abort.signal.aborted) setListError(phoneChangeMessage(failure)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [page, revision]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => { clearInterval(timer); generation.current += 1; controller.current?.abort(); }; }, []);
  function close() { generation.current += 1; controller.current?.abort(); lock.current = false; setBusy(false); setOpen(false); setItem(null); setDetailId(''); setError(''); setCode(''); }
  async function run(operation: (signal: AbortSignal, active: () => boolean) => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    const attempt = ++generation.current, abort = new AbortController(); controller.current = abort;
    const active = () => generation.current === attempt && !abort.signal.aborted && session === getAuthSessionVersion();
    try { await operation(abort.signal, active); }
    catch (failure) { if (active()) setError(phoneChangeMessage(failure)); }
    finally { if (generation.current === attempt) { lock.current = false; setBusy(false); } }
  }
  function create(value: PrivacyKind) { close(); key.current = crypto.randomUUID(); setKind(value); setReason(''); setConfirmed(false); setOpen(true); }
  const expired = item?.expires_at && Date.parse(item.expires_at) <= now;
  const wait = item?.resend_at ? Math.max(0, Math.ceil((Date.parse(item.resend_at) - now) / 1000)) : 0;
  const validCode = item?.otp_expires_at && Date.parse(item.otp_expires_at) > now;
  const refreshed = () => reload(value => value + 1);
  return <section aria-label="حریم خصوصی و اطلاعات حساب" className={panel + ' space-y-5'} dir="rtl">
    <h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck className="size-5" />حریم خصوصی و اطلاعات حساب</h2>
    <p className="text-sm leading-7 text-muted-foreground">خروجی متنی JSON شامل اطلاعات حساب، آگهی‌ها، پیام‌های ارسالی، گفتگوهای پشتیبانی، درخواست‌ها، کیف پول و سوابق شخصی است. فایل‌های عکس و مدارک به‌صورت فهرست مشخصات ارائه می‌شوند؛ اصل فایل‌ها از بخش مربوطه قابل دریافت‌اند. خروجی فقط پس از OTP در همین نشست و تا ۱۵ دقیقه قابل دریافت است.</p>
    <div className="flex flex-wrap gap-3"><Button type="button" variant="outline" onClick={() => create('export')}><Download className="size-4" />دریافت اطلاعات شخصی</Button><Button type="button" variant="outline" className="text-red-700" onClick={() => create('deletion')}><Trash2 className="size-4" />درخواست حذف حساب</Button><Button type="button" variant="ghost" onClick={refreshed}>به‌روزرسانی درخواست‌ها</Button></div>
    {listError && <div role="alert" className="text-sm text-red-700">{listError}<Button type="button" variant="ghost" onClick={refreshed}>تلاش دوباره</Button></div>}
    {loading && <p role="status">در حال دریافت درخواست‌ها…</p>}
    {data?.results.length === 0 && <p className="text-sm text-muted-foreground">درخواستی ثبت نشده است.</p>}
    <div className="space-y-3">{data?.results.map(row => <button type="button" key={row.id} className="w-full rounded-xl border p-4 text-right hover:bg-muted/30" onClick={() => { close(); setDetailId(row.id); setKind(row.kind); setOpen(true); void run(async (signal, active) => { const value = await privacyApi.read(row.id, signal); if (active()) setItem(value); }); }}><span className="flex flex-wrap justify-between gap-2"><b>{kindLabel(row.kind)}</b><span className="text-sm">{row.status_label}</span></span><span className="mt-2 block break-all text-xs text-muted-foreground" dir="ltr">{row.tracking_code}</span><span className="mt-2 block text-xs">{date(row.created_at)} · جزئیات و پیگیری</span></button>)}</div>
    <Pager page={page} data={data} busy={loading} change={setPage} />
    <Dialog open={open} onOpenChange={value => { if (!value) close(); }}><DialogContent dir="rtl" className="max-h-[90svh] overflow-y-auto sm:max-w-lg"><DialogHeader className="text-right sm:text-right"><DialogTitle>{item ? kindLabel(item.kind) : kindLabel(kind)}</DialogTitle><DialogDescription>کد تأیید فقط برای همین درخواست معتبر است. بستن پنجره درخواست ثبت‌شده را لغو نمی‌کند.</DialogDescription></DialogHeader>
      {!item && detailId ? <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async (signal, active) => { const result = await privacyApi.read(detailId, signal); if (active()) setItem(result); })}>دریافت جزئیات درخواست</Button> : !item ? <div className="space-y-4">
        {kind === 'deletion' && <><p className="rounded-xl bg-red-50 p-3 text-sm leading-7 text-red-800">این فرم درخواست بررسی حذف است. حساب، کیف پول و سوابق شما خودکار حذف نمی‌شوند. پاسخ مدیر و کد پیگیری در همین بخش نمایش داده می‌شوند.</p><Label htmlFor="privacy-reason">دلیل درخواست (اختیاری)</Label><Textarea id="privacy-reason" maxLength={1000} value={reason} disabled={busy} onChange={e => { setReason(e.target.value); key.current = crypto.randomUUID(); }} /></>}
        <label className="flex items-start gap-2 text-sm leading-7"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} className="mt-2" />{kind === 'export' ? 'از شخصی‌بودن فایل آگاه‌ام و دریافت اطلاعات حسابم را تأیید می‌کنم.' : 'ثبت درخواست بررسی حذف و ادامهٔ فعالیت حساب تا زمان رسیدگی را تأیید می‌کنم.'}</label>
        <Button type="button" disabled={busy || !confirmed} onClick={() => void run(async (signal, active) => { const value = await privacyApi.start(kind, reason, key.current, signal); if (!active()) return; setItem(value); refreshed(); const sent = await privacyApi.send(value.id, signal); if (active()) setItem(sent); })}>ارسال کد تأیید</Button>
      </div> : <div className="space-y-4"><RequestDetails item={item} />
        {item.status === 'verifying' && !expired && <div className="space-y-3"><Label htmlFor="privacy-code">کد پیامکی شماره حساب</Label><Input id="privacy-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={busy} onChange={e => setCode(latinDigits(e.target.value))} />
          <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || code.length !== 6 || !validCode} onClick={() => void run(async (signal, active) => { const result = await privacyApi.verify(item.id, code, signal); if (active()) { setItem(result); setCode(''); refreshed(); } })}>تأیید و ثبت درخواست</Button><Button type="button" variant="outline" disabled={busy || wait > 0} onClick={() => void run(async (signal, active) => { const result = await privacyApi.send(item.id, signal); if (active()) setItem(result); })}>{wait > 0 ? `ارسال دوباره تا ${wait} ثانیه` : 'ارسال کد جدید'}</Button></div>
        </div>}
        {expired && <p role="status" className="text-sm text-amber-700">اعتبار درخواست تمام شده است؛ درخواست جدید ثبت کنید.</p>}
          <div className="flex flex-wrap gap-2">{item.status === 'ready' && !expired && <Button type="button" disabled={busy} onClick={() => void run(async (signal, active) => { await downloadPersonalData(item.id, signal); if (active()) { refreshed(); const result = await privacyApi.read(item.id, signal); if (active()) setItem(result); } })}><Download className="size-4" />دانلود فایل JSON</Button>}
          {cancellable(item) && <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async (signal, active) => { const result = await privacyApi.cancel(item.id, signal); if (active()) { setItem(result); refreshed(); } })}>لغو درخواست</Button>}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(async (signal, active) => { const result = await privacyApi.read(item.id, signal); if (active()) setItem(result); })}>بررسی وضعیت</Button>
        </div>
      </div>}
      {busy && <p role="status" className="flex gap-2 text-sm"><Loader2 className="size-4 animate-spin" />در حال انجام…</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <Button type="button" variant="ghost" onClick={close}>بستن</Button>
    </DialogContent></Dialog>
  </section>;
}

export function AdminPrivacyPanel() {
  const user = useAuth(state => state.currentUser);
  return user ? <AdminPrivacyContent key={`${user.id}:${getAuthSessionVersion()}`} /> : null;
}

function AdminPrivacyContent() {
  const [page, setPage] = useState(1), [q, setQ] = useState(''), [query, setQuery] = useState(''), [status, setStatus] = useState(''), [revision, reload] = useState(0);
  const [data, setData] = useState<PrivacyPage | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false), [item, setItem] = useState<PrivacyRequest | null>(null), [reply, setReply] = useState(''), [decision, setDecision] = useState('reviewing'), [detailError, setDetailError] = useState(''), [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null), lock = useRef(false), version = useRef(0);
  useEffect(() => { const timer = setTimeout(() => { setQuery(q); setPage(1); }, 400); return () => clearTimeout(timer); }, [q]);
  if (useInputsChanged([page, query, status, revision])) {
      setLoading(true);
      setData(null);
      setError('');
  }
  useEffect(() => {
    const abort = new AbortController();
    privacyApi.adminList(page, query, status, abort.signal).then(result => { if (!abort.signal.aborted) setData(result); }).catch(failure => { if (!abort.signal.aborted) setError(phoneChangeMessage(failure)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [page, query, status, revision]);
  useEffect(() => () => { version.current += 1; controller.current?.abort(); }, []);
  function close() { version.current += 1; controller.current?.abort(); lock.current = false; setOpen(false); setBusy(false); setItem(null); }
  async function run(operation: (signal: AbortSignal, active: () => boolean) => Promise<void>) {
    if (lock.current) return; lock.current = true; setBusy(true); setDetailError('');
    const generation = ++version.current, abort = new AbortController(); controller.current = abort;
    const active = () => version.current === generation && !abort.signal.aborted;
    try { await operation(abort.signal, active); } catch (failure) { if (active()) setDetailError(phoneChangeMessage(failure)); }
    finally { if (version.current === generation) { lock.current = false; setBusy(false); } }
  }
  return <section aria-label="درخواست‌های حریم خصوصی" dir="rtl" className={panel + ' space-y-5'}>
    <h2 className="flex gap-2 text-lg font-bold"><FileText className="size-5" />درخواست‌های حذف حساب</h2>
    <p className="text-sm leading-7 text-muted-foreground">فقط درخواست‌های تأییدشده با OTP نمایش داده می‌شوند. پاسخ برای کاربر و در اعلان‌های او ثبت می‌شود. تأیید درخواست، حساب را حذف یا غیرفعال نمی‌کند؛ اجرای حذف و بررسی تسویه و سوابق مستقل است. مدیر به فایل خروجی شخصی سایر کاربران دسترسی ندارد.</p>
    <div className="flex flex-wrap gap-3"><Input aria-label="جست‌وجوی درخواست‌های حذف" className="w-full sm:max-w-xs" placeholder="نام، موبایل، کد پیگیری یا دلیل" value={q} onChange={e => setQ(e.target.value)} maxLength={120} /><select aria-label="وضعیت درخواست حذف" className="h-10 rounded-xl border bg-white px-3 text-sm" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">همه وضعیت‌ها</option>{['pending', 'reviewing', 'approved', 'rejected', 'cancelled'].map(value => <option key={value} value={value}>{privacyStatuses[value]}</option>)}</select><Button type="button" variant="outline" onClick={() => reload(value => value + 1)}>به‌روزرسانی</Button></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}{loading && <p role="status">در حال دریافت…</p>}
    {data?.results.length === 0 && <p className="text-sm text-muted-foreground">درخواستی با این فیلترها پیدا نشد.</p>}
    <div className="space-y-3">{data?.results.map(row => <button type="button" key={row.id} className="w-full rounded-xl border p-4 text-right" onClick={() => { close(); setOpen(true); setReply(''); setDecision('reviewing'); void run(async (signal, active) => { const result = await privacyApi.read(row.id, signal, true); if (active()) { setItem(result); setDecision(result.status === 'reviewing' ? 'approved' : 'reviewing'); } }); }}><span className="flex flex-wrap justify-between gap-2"><b>{row.user?.name}</b><span className="text-sm">{row.status_label}</span></span><span className="mt-2 block text-sm" dir="ltr">{row.user?.phone}</span><span className="mt-2 block break-all text-xs" dir="ltr">{row.tracking_code}</span><span className="mt-2 block text-xs">{date(row.created_at)} · مشاهده و رسیدگی</span></button>)}</div>
    <Pager page={page} data={data} busy={loading} change={setPage} />
    <Dialog open={open} onOpenChange={value => { if (!value) close(); }}><DialogContent dir="rtl" className="max-h-[90svh] overflow-y-auto sm:max-w-xl"><DialogHeader className="text-right sm:text-right"><DialogTitle>رسیدگی به درخواست حذف حساب</DialogTitle><DialogDescription>پاسخ در تاریخچه درخواست و اعلان کاربر نمایش داده می‌شود.</DialogDescription></DialogHeader>
      {item && <><p className="text-sm font-bold">{item.user?.name}</p><RequestDetails item={item} />
        {item.review_checks && <div className="rounded-xl bg-amber-50 p-3 text-sm leading-7"><b>موارد لازم برای بررسی پیش از اجرای حذف</b><p>بیعانه‌های مسدود: {item.review_checks.held_deposits} · شارژ در انتظار: {item.review_checks.pending_topups} · خدمات باز: {item.review_checks.open_services}</p><p>مالک کسب‌وکار: {item.review_checks.business_owner ? 'بله' : 'خیر'}</p>{item.review_checks.wallet.map((wallet, i) => <p key={i}>اعتبار اولیه: {wallet.initial_credit.toLocaleString('fa-IR')} · شارژ آزمایشی: {wallet.sandbox_credit.toLocaleString('fa-IR')} تومان</p>)}<p>این اعداد چک‌لیست کامل تعهدات نیستند؛ سوابق معامله و ارتباط با طرف‌های دیگر نیز باید بررسی شوند.</p></div>}
        {['pending', 'reviewing'].includes(item.status) && <div className="space-y-3"><Label htmlFor="privacy-decision">نتیجه بررسی</Label><select id="privacy-decision" className="h-10 w-full rounded-xl border bg-white px-3 text-sm" value={decision} onChange={e => setDecision(e.target.value)} disabled={busy}>{['reviewing', 'approved', 'rejected'].filter(value => value !== item.status).map(value => <option key={value} value={value}>{privacyStatuses[value]}</option>)}</select><Label htmlFor="privacy-admin-reply">پاسخ قابل مشاهده برای کاربر</Label><Textarea id="privacy-admin-reply" maxLength={2000} value={reply} onChange={e => setReply(e.target.value)} disabled={busy} /><Button type="button" disabled={busy || !reply.trim()} onClick={() => void run(async (signal, active) => { const result = await privacyApi.review(item, decision, reply, signal); if (active()) { setItem(result); setReply(''); reload(value => value + 1); } })}>ثبت پاسخ</Button></div>}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async (signal, active) => { const result = await privacyApi.read(item.id, signal, true); if (active()) { setItem(result); setDecision(result.status === 'reviewing' ? 'approved' : 'reviewing'); } })}>دریافت آخرین وضعیت</Button>
      </>}
      {busy && <p role="status">در حال انجام…</p>}{detailError && <p role="alert" className="text-sm text-red-700">{detailError}</p>}<Button type="button" variant="ghost" onClick={close}>بستن</Button>
    </DialogContent></Dialog>
  </section>;
}
