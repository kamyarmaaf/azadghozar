'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { operatorApi, type PrivatePage, type OperatorGrant, type OperatorReview } from '@/lib/smart-vehicle-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { getAuthSessionVersion } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';

export const privateDate = (date: string) => new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));
export const privateError = (e: unknown) => e instanceof Error ? e.message : 'انجام درخواست ممکن نشد.';
export function PrivatePager({ page, data, loading, onPage }: { page: number; data: PrivatePage<unknown> | null; loading: boolean; onPage: (page: number) => void }) {
  return <nav aria-label="صفحه‌بندی" className="flex flex-wrap items-center justify-center gap-3 py-4 text-sm">
    <Button variant="outline" type="button" disabled={loading || !data?.previous} onClick={() => onPage(page - 1)}>قبلی</Button>
    <span>صفحه {toPersianNumber(page)}</span>
    <Button variant="outline" type="button" disabled={loading || !data?.next} onClick={() => onPage(page + 1)}>بعدی</Button>
  </nav>;
}

export function OwnerOperatorAccess({ vehicle }: { vehicle: string }) {
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [data, setData] = useState<PrivatePage<OperatorGrant> | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [operator, setOperator] = useState(''), [identity, setIdentity] = useState<{ id: number; name: string } | null>(null);
  const [days, setDays] = useState('7'), [services, setServices] = useState(false), [documents, setDocuments] = useState(false), [confirmed, setConfirmed] = useState(false);
  const [reviews, setReviews] = useState<OperatorGrant | null>(null), [revoke, setRevoke] = useState<OperatorGrant | null>(null);
  const alive = useRef(true), preview = useRef<AbortController | null>(null), key = useRef<string | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; preview.current?.abort(); }; }, []);
  if (useInputsChanged([vehicle, page, revision])) {
      setData(null);
      setError('');
      setLoading(true);
  }
  useEffect(() => {
    const controller = new AbortController();
    operatorApi.grants(vehicle, page, controller.signal).then(r => { if (!controller.signal.aborted) setData(r); })
      .catch(e => { if (!controller.signal.aborted) setError(privateError(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [vehicle, page, revision]);
  async function checkOperator() {
    preview.current?.abort(); const controller = new AbortController(); preview.current = controller;
    setIdentity(null); setError(''); setBusy(true);
    try { const result = await operatorApi.preview(vehicle, normalizeAuthDigits(operator).trim(), controller.signal); if (!controller.signal.aborted) setIdentity(result); }
    catch (e) { if (!controller.signal.aborted) setError(privateError(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function mutate(run: () => Promise<unknown>, done: () => void) {
    if (busy) return; const session = getAuthSessionVersion(); setBusy(true); setError('');
    try { await run(); if (alive.current && session === getAuthSessionVersion()) { done(); setRevision(v => v + 1); } }
    catch (e) { if (alive.current && session === getAuthSessionVersion()) setError(privateError(e)); }
    finally { if (alive.current && session === getAuthSessionVersion()) setBusy(false); }
  }
  function grant(e: FormEvent) {
    e.preventDefault(); if (!identity || !confirmed) return;
    key.current ??= crypto.randomUUID();
    void mutate(() => operatorApi.grant(vehicle, { operator: identity.id, days: Number(days), allow_services: services, allow_documents: documents, confirmed }, key.current!), () => { key.current = null; setIdentity(null); setOperator(''); setConfirmed(false); setServices(false); setDocuments(false); setDays('7'); setPage(1); });
  }
  function changed() { key.current = null; setConfirmed(false); }
  return <section aria-label="دسترسی اپراتور" className="min-w-0 space-y-4 pt-4">
    <p className="text-sm leading-7 text-muted-foreground">تنها اپراتوری که شما انتخاب و تأیید می‌کنید به مشخصات و توضیحات خودرو دسترسی می‌گیرد. سوابق خدمات و مدارک، هرکدام اجازهٔ جداگانه دارند. بررسی اپراتور به معنای استعلام رسمی یا تأیید مالکیت نیست.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}<Button size="sm" variant="outline" onClick={() => setRevision(v => v + 1)}>تلاش دوباره</Button></p>}
    <form onSubmit={grant} className="space-y-3 rounded-xl border p-4">
      <fieldset disabled={busy} className="space-y-3">
        <label className="grid gap-2 text-sm">شناسه اپراتور<Input inputMode="numeric" maxLength={19} value={operator} onChange={e => { preview.current?.abort(); setOperator(e.target.value); setIdentity(null); changed(); }} /></label>
        <Button type="button" variant="outline" disabled={!operator.trim()} onClick={() => void checkOperator()}>بررسی هویت اپراتور</Button>
        {identity && <p className="text-sm font-bold">اپراتور انتخاب‌شده: {identity.name} · {toPersianNumber(identity.id)}</p>}
        <label className="grid gap-2 text-sm">مدت دسترسی<select className="h-10 rounded-md border bg-white px-3" value={days} onChange={e => { setDays(e.target.value); changed(); }}><option value="7">۷ روز</option><option value="30">۳۰ روز</option><option value="90">۹۰ روز</option></select></label>
        <label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" checked={services} onChange={e => { setServices(e.target.checked); changed(); }} />اجازه مشاهده سوابق خدمات، هزینه‌ها و توضیحات آن‌ها</label>
        <label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" checked={documents} onChange={e => { setDocuments(e.target.checked); changed(); }} />اجازه مشاهده و دریافت همه مدارک این خودرو</label>
        <p className="text-xs leading-6 text-muted-foreground">لغو مجوز، دسترسی بعدی را می‌بندد؛ نسخه‌ای که قبلاً دریافت شده از دستگاه اپراتور حذف نمی‌شود. مدارک یا سوابق جدید نیز تا پایان مجوز در محدودهٔ انتخاب‌شده قرار می‌گیرند.</p>
        <label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />هویت اپراتور و محدوده دسترسی بالا را بررسی کرده‌ام و اجازه می‌دهم.</label>
        <Button disabled={!identity || !confirmed} type="submit">اعطای دسترسی</Button>
      </fieldset>
    </form>
    {loading ? <p role="status">در حال دریافت مجوزها…</p> : data?.results.length === 0 ? <p className="text-sm">مجوزی صادر نشده است.</p> : data?.results.map(item => <article key={item.id} className="space-y-2 rounded-xl border p-4 text-sm">
      <h3 className="font-bold">{item.operator_name}</h3><p>{item.revoked_at ? 'لغوشده' : item.active ? 'فعال' : 'غیرفعال'} · پایان: {privateDate(item.expires_at)}</p>
      <p>مشخصات فنی و توضیحات{item.allow_services ? ' · سوابق خدمات' : ''}{item.allow_documents ? ' · مدارک خودرو' : ''}</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setReviews(item)}>گزارش‌های اپراتور</Button>{!item.revoked_at && <Button size="sm" variant="outline" disabled={busy} onClick={() => setRevoke(item)}>لغو دسترسی</Button>}</div>
    </article>)}
    <PrivatePager page={page} data={data} loading={loading || busy} onPage={setPage} />
    <Dialog open={!!revoke} onOpenChange={open => { if (!open && !busy) setRevoke(null); }}><DialogContent><DialogHeader><DialogTitle>لغو دسترسی اپراتور</DialogTitle><DialogDescription>دسترسی بعدی {revoke?.operator_name} به این خودرو بسته می‌شود. گزارش‌های ثبت‌شده برای شما باقی می‌مانند.</DialogDescription></DialogHeader>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<Button disabled={busy} onClick={() => { if (revoke) void mutate(() => operatorApi.revoke(vehicle, revoke.id), () => setRevoke(null)); }}>تأیید لغو دسترسی</Button></DialogContent></Dialog>
    <Dialog open={!!reviews} onOpenChange={open => { if (!open) setReviews(null); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>گزارش‌های اپراتور</DialogTitle><DialogDescription>نظر اپراتور درباره اطلاعات ثبت‌شده توسط شما؛ این گزارش گواهی رسمی نیست.</DialogDescription></DialogHeader>{reviews && <OwnerReviews key={reviews.id} vehicle={vehicle} grant={reviews.id} />}</DialogContent></Dialog>
  </section>;
}
function OwnerReviews({ vehicle, grant }: { vehicle: string; grant: string }) {
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [data, setData] = useState<PrivatePage<OperatorReview> | null>(null);
  if (useInputsChanged([vehicle, grant, page, revision])) {
      setLoading(true);
      setError('');
      setData(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    operatorApi.ownerReviews(vehicle, grant, page, controller.signal).then(r => { if (!controller.signal.aborted) setData(r); }).catch(e => { if (!controller.signal.aborted) setError(privateError(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [vehicle, grant, page, revision]);
  return <><ReviewList data={data} loading={loading} error={error} onRetry={() => setRevision(v => v + 1)} /><PrivatePager page={page} data={data} loading={loading} onPage={setPage} /></>;
}
export function ReviewList({ data, loading, error, onRetry }: { data: PrivatePage<OperatorReview> | null; loading: boolean; error: string; onRetry: () => void }) {
  return loading ? <p role="status">در حال دریافت…</p> : error ? <p role="alert">{error}<Button variant="outline" onClick={onRetry}>تلاش دوباره</Button></p> : <>{data?.results.length === 0 && <p className="text-sm">هنوز گزارشی ثبت نشده است.</p>}{data?.results.map(item => <article key={item.id} className="space-y-2 rounded-xl border p-4"><p className="whitespace-pre-wrap break-words text-sm leading-7">{item.body}</p><p className="text-xs text-muted-foreground">{privateDate(item.created_at)} · نسخه مشخصات: {toPersianNumber(item.vehicle_version)}</p></article>)}</>;
}
