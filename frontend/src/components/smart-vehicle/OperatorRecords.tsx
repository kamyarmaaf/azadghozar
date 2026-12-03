'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { operatorApi, downloadOperatorDocument, type OperatorGrant, type PrivatePage, type PrivateVehicle, type OperatorReview, type VehicleService, type VehicleDocument } from '@/lib/smart-vehicle-api';
import { PrivatePager, privateDate, privateError, ReviewList } from './OperatorAccess';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';

export function OperatorRecords({ operatorId }: { operatorId: number | string }) {
  const [filter, setFilter] = useState({ q: '', status: '', page: 1 }), [revision, setRevision] = useState(0);
  const [data, setData] = useState<PrivatePage<OperatorGrant> | null>(null), [selected, setSelected] = useState<OperatorGrant | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  if (useInputsChanged([filter, revision])) {
      setLoading(true);
      setError('');
      setData(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      operatorApi.records(filter.page, filter.q.trim(), filter.status, controller.signal).then(r => {
        if (!controller.signal.aborted) setData(r);
      }).catch(e => { if (!controller.signal.aborted) { if (e instanceof ApiError && e.status === 404 && filter.page > 1) setFilter(f => ({ ...f, page: 1 })); else setError(privateError(e)); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filter, revision]);
  return <section aria-label="پرونده‌های دارای مجوز" className="min-w-0 space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
    <div className="space-y-2"><h2 className="font-bold">پرونده‌های دارای مجوز مالک</h2><p className="text-sm leading-7 text-muted-foreground">شناسه شما برای اعطای دسترسی توسط مالک: <strong>{toPersianNumber(operatorId)}</strong>. مالک در گاراژ شخصی، بخش «دسترسی اپراتور»، محدوده و مدت مجوز را تعیین می‌کند. پرونده‌های بدون مجوز در این فهرست نمایش داده نمی‌شوند.</p></div>
    <div className="flex flex-wrap gap-3"><Input aria-label="جست‌وجوی پرونده‌ها" maxLength={100} placeholder="برند یا مدل خودرو" className="min-w-0 sm:max-w-xs" value={filter.q} onChange={e => { setLoading(true); setData(null); setFilter(f => ({ ...f, q: e.target.value, page: 1 })); }} /><select aria-label="وضعیت بررسی پرونده" className="h-10 max-w-full rounded-md border bg-white px-3 text-sm" value={filter.status} onChange={e => setFilter(f => ({ ...f, status: e.target.value, page: 1 }))}><option value="">همه وضعیت‌ها</option><option value="pending">در انتظار بررسی</option><option value="reviewed">گزارش ثبت‌شده</option></select><Button variant="outline" onClick={() => setRevision(v => v + 1)}>به‌روزرسانی</Button></div>
    {loading ? <p role="status">در حال دریافت پرونده‌ها…</p> : error ? <p role="alert" className="text-sm text-red-700">{error}</p> : data?.results.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">پرونده‌ای با این شرایط و مجوز فعال وجود ندارد.</p> : data?.results.map(item => <article key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm"><div className="min-w-0 space-y-2 break-words"><h3 className="font-bold">{item.vehicle_label}</h3><p>مالک: {item.owner_name}</p><p>{item.reviewed_at ? 'گزارش ثبت‌شده' : 'در انتظار بررسی'} · پایان مجوز: {privateDate(item.expires_at)}</p><p className="text-muted-foreground">مشخصات{item.allow_services ? ' · خدمات' : ''}{item.allow_documents ? ' · مدارک' : ''}</p></div><Button variant="outline" onClick={() => setSelected(item)}>باز کردن پرونده</Button></article>)}
    <PrivatePager page={filter.page} data={data} loading={loading} onPage={page => setFilter(f => ({ ...f, page }))} />
    <Dialog open={!!selected} onOpenChange={open => { if (!open) { setSelected(null); setRevision(v => v + 1); } }}><DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>بررسی پرونده شناسنامه</DialogTitle><DialogDescription>نظر شما برای مالک نمایش داده می‌شود؛ گزارش، گواهی رسمی یا تأیید اصالت مدارک نیست.</DialogDescription></DialogHeader>{selected && <RecordDetails key={selected.id} id={selected.id} />}</DialogContent></Dialog>
  </section>;
}
function RecordDetails({ id }: { id: string }) {
  const [data, setData] = useState<{ grant: OperatorGrant; vehicle: PrivateVehicle } | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0), [tab, setTab] = useState('specs');
  if (useInputsChanged([id, revision])) {
      setLoading(true);
      setError('');
      setData(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    operatorApi.record(id, controller.signal).then(r => { if (!controller.signal.aborted) setData(r); }).catch(e => { if (!controller.signal.aborted) setError(privateError(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, revision]);
  if (loading) return <p role="status">در حال بررسی مجوز…</p>;
  if (error || !data) return <div role="alert" className="space-y-3 text-sm"><p>{error || 'پرونده در دسترس نیست.'}</p><Button variant="outline" onClick={() => setRevision(v => v + 1)}>بررسی دوباره مجوز</Button></div>;
  const { grant, vehicle } = data;
  return <div className="min-w-0 space-y-4">
    <p className="text-sm">{grant.vehicle_label} · مالک: {grant.owner_name}</p><p className="text-xs text-muted-foreground">پایان دسترسی: {privateDate(grant.expires_at)}</p>
    <div role="group" aria-label="بخش‌های پرونده" className="flex flex-wrap gap-2">{[['specs', 'مشخصات'], ...(grant.allow_services ? [['services', 'سوابق خدمات']] : []), ...(grant.allow_documents ? [['documents', 'مدارک خودرو']] : []), ['reviews', 'گزارش بررسی']].map(([value, label]) => <Button key={value} size="sm" variant={tab === value ? 'default' : 'outline'} aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</Button>)}</div>
    {tab === 'specs' ? <dl className="grid gap-3 rounded-xl border p-4 text-sm sm:grid-cols-2">{[['برند', vehicle.brand], ['مدل', vehicle.model], ['سال', toPersianNumber(vehicle.year)], ['کارکرد', toPersianNumber(vehicle.mileage)], ['رنگ', vehicle.color], ['سوخت', vehicle.fuel], ['گیربکس', vehicle.transmission], ['نوع بدنه', vehicle.body_type], ['توضیحات مالک', vehicle.notes]].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words leading-7">{value || 'ثبت نشده'}</dd></div>)}</dl> : <RecordChildren key={tab} id={id} tab={tab} />}
  </div>;
}
function RecordChildren({ id, tab }: { id: string; tab: string }) {
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [data, setData] = useState<PrivatePage<OperatorReview | VehicleDocument | VehicleService> | null>(null), [body, setBody] = useState('');
  const key = useRef<string | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (useInputsChanged([id, tab, page, revision])) {
      setLoading(true);
      setError('');
      setData(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    const read = tab === 'reviews' ? operatorApi.reviews : tab === 'services' ? operatorApi.services : operatorApi.documents;
    (read(id, page, controller.signal) as Promise<PrivatePage<OperatorReview | VehicleDocument | VehicleService>>).then(r => { if (!controller.signal.aborted) setData(r); }).catch(e => { if (!controller.signal.aborted) setError(privateError(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, tab, page, revision]);
  async function mutate(run: () => Promise<unknown>, done: () => void) {
    if (busy) return; const session = getAuthSessionVersion(); setBusy(true); setError(''); setMessage('');
    try { await run(); if (alive.current && session === getAuthSessionVersion()) done(); }
    catch (e) { if (alive.current && session === getAuthSessionVersion()) { setError(privateError(e)); setData(null); } }
    finally { if (alive.current && session === getAuthSessionVersion()) setBusy(false); }
  }
  function submit(e: FormEvent) {
    e.preventDefault(); if (!body.trim()) return; key.current ??= crypto.randomUUID();
    void mutate(() => operatorApi.review(id, body, key.current!), () => { setBody(''); key.current = null; setPage(1); setRevision(v => v + 1); setMessage('گزارش ثبت شد و برای مالک قابل مشاهده است.'); });
  }
  return <div className="space-y-3">
    {message && <p role="status" className="text-sm text-green-700">{message}</p>}
    {tab === 'reviews' && <form onSubmit={submit} className="space-y-3"><label className="grid gap-2 text-sm">گزارش بررسی<Textarea required maxLength={3000} disabled={busy} value={body} onChange={e => { setBody(e.target.value); key.current = null; }} /></label><Button disabled={busy || loading || !!error || !body.trim()}>ثبت گزارش برای مالک</Button></form>}
    {tab === 'reviews' ? <ReviewList data={data as PrivatePage<OperatorReview> | null} loading={loading} error={error} onRetry={() => setRevision(v => v + 1)} /> : loading ? <p role="status">در حال دریافت…</p> : error ? <p role="alert" className="text-sm text-red-700">{error}<Button variant="outline" onClick={() => setRevision(v => v + 1)}>تلاش دوباره</Button></p> : data?.results.length === 0 ? <p className="text-sm">موردی ثبت نشده است.</p> : data?.results.map(item => <article key={item.id} className="space-y-2 rounded-xl border p-4 text-sm"><h3 className="font-bold">{'title' in item ? item.title : ''}</h3>{tab === 'documents' ? <><p className="break-all text-xs">{(item as VehicleDocument).original_name}</p><Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(() => downloadOperatorDocument(id, item as VehicleDocument), () => setMessage('مدرک دریافت شد.'))}>دریافت مدرک</Button></> : <><p>تاریخ: {privateDate((item as VehicleService).performed_on + 'T12:00:00Z')}</p><p>کارکرد: {toPersianNumber((item as VehicleService).mileage ?? '—')} · هزینه: {toPersianNumber((item as VehicleService).cost ?? '—')} تومان</p><p className="whitespace-pre-wrap break-words leading-7">{(item as VehicleService).notes}</p></>}</article>)}
    <PrivatePager page={page} data={data} loading={loading || busy} onPage={setPage} />
  </div>;
}
