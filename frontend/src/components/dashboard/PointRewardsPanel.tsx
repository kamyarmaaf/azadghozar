'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { pointRewardsApi, rewardCursor, type RewardCatalog, type PointReward, type RewardReceipt, type RewardPage, type BoostTarget } from '@/lib/point-rewards-api';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { useNavigation } from '@/stores/navigation';
import { toPersianNumber as number } from '@/lib/utils';
const errorText = (e: unknown) => e instanceof Error ? e.message : 'انجام درخواست ممکن نشد.';
function Pager({ data, section, loading, onCursor }: { data: RewardPage<unknown> | null; section: 'history' | 'targets'; loading: boolean; onCursor: (cursor: string | null) => void }) {
  return <nav aria-label={section === 'history' ? 'صفحه‌بندی مصرف امتیاز' : 'صفحه‌بندی آگهی‌های قابل بوست'} className="mt-4 flex justify-center gap-3"><Button size="sm" variant="outline" disabled={loading || !data?.previous} onClick={() => onCursor(rewardCursor(data!.previous, section))}>قبلی</Button><Button size="sm" variant="outline" disabled={loading || !data?.next} onClick={() => onCursor(rewardCursor(data!.next, section))}>بعدی</Button></nav>;
}
export function PointRewardsPanel({ onRedeemed }: { onRedeemed: () => void }) {
  const navigate = useNavigation(s => s.navigateTo);
  const [catalog, setCatalog] = useState<RewardCatalog | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0), [reward, setReward] = useState<PointReward | null>(null), [busy, setBusy] = useState(false), [target, setTarget] = useState<BoostTarget | null>(null);
  const key = useRef<string | null>(null), locked = useRef(false), alive = useRef(true), callback = useRef(onRedeemed);
  useEffect(() => { callback.current = onRedeemed; }, [onRedeemed]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (useInputsChanged([revision])) {
      setLoading(true);
      setCatalog(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    pointRewardsApi.catalog(controller.signal).then(r => { if (!controller.signal.aborted) setCatalog(r); }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);
  async function redeem() {
    if (locked.current || !reward || (reward.kind === 'boost' && !target)) return;
    const session = getAuthSessionVersion(); locked.current = true; setBusy(true); setError(''); setMessage(''); key.current ??= crypto.randomUUID();
    try {
      const result = await pointRewardsApi.redeem(reward.kind, reward.cost, key.current, target?.id);
      if (!alive.current || session !== getAuthSessionVersion()) return;
      setMessage(`${result.receipt.label} با کسر ${number(result.receipt.cost)} امتیاز ثبت شد.`);
      key.current = null; setReward(null); setTarget(null); setRevision(v => v + 1); callback.current();
    } catch (e) {
      if (alive.current && session === getAuthSessionVersion()) {
        setError(errorText(e)); setRevision(v => v + 1);
        if (e instanceof ApiError && (e.status === 409 || e.status === 404)) { setReward(null); setTarget(null); key.current = null; }
      }
    } finally { locked.current = false; if (alive.current && session === getAuthSessionVersion()) setBusy(false); }
  }
  function choose(item: PointReward) { setReward(item); setTarget(null); key.current = null; setError(''); setMessage(''); }
  return <section aria-label="مصرف امتیازها" className="min-w-0 space-y-4">
    <Card><CardHeader><CardTitle className="text-base">مزایای امتیازی</CardTitle></CardHeader><CardContent className="space-y-4">
      <p className="text-sm leading-7 text-muted-foreground">بوست، آگهی فعال شما را در مرتب‌سازی «جدیدترین» بالا می‌آورد. اعتبار پاداش، یک ثبت آگهی اضافه می‌دهد؛ استفاده از آن به پلن فعال و بررسی معمول آگهی نیاز دارد.</p>
      {loading && <p role="status">در حال دریافت مزایا…</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}<Button variant="outline" size="sm" onClick={() => { setError(''); setRevision(v => v + 1); }}>به‌روزرسانی مزایا</Button></p>}
      {message && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">{message}</p>}
      {catalog && <><p className="text-sm">قابل استفاده: <strong>{number(catalog.balance)} امتیاز</strong> · مصرف‌شده: {number(catalog.spent)} امتیاز</p><p className="text-sm">اعتبار پاداش آمادهٔ ثبت آگهی: <strong>{number(catalog.listing_credits)}</strong></p>
        <div className="grid gap-3 sm:grid-cols-2">{catalog.rewards.map(item => <article key={item.kind} className="flex min-w-0 flex-col gap-3 rounded-xl border p-4"><h3 className="font-semibold">{item.label}</h3><p className="text-sm text-muted-foreground">{item.enabled ? `${number(item.cost)} امتیاز` : 'مدیر هنوز این مزیت را فعال نکرده است.'}</p><Button className="mt-auto" variant="outline" disabled={loading || busy || !item.enabled || catalog.balance < item.cost} onClick={() => choose(item)}>دریافت {item.kind === 'boost' ? 'بوست' : 'اعتبار آگهی'}</Button>{item.enabled && catalog.balance < item.cost && <p className="text-xs text-muted-foreground">{number(item.cost - catalog.balance)} امتیاز دیگر لازم دارید.</p>}</article>)}</div>
        {catalog.listing_credits > 0 && <Button variant="outline" onClick={() => navigate('sell')}>ثبت آگهی با اعتبار پاداش</Button>}
      </>}
    </CardContent></Card>
    <RedemptionHistory revision={revision} />
    <Dialog open={!!reward} onOpenChange={open => { if (!open && !busy) setReward(null); }}><DialogContent className="max-h-[86dvh] overflow-y-auto" onInteractOutside={event => { if (busy) event.preventDefault(); }}><DialogHeader><DialogTitle>دریافت {reward?.label}</DialogTitle><DialogDescription>با تأیید، {number(reward?.cost ?? 0)} امتیاز کسر و مزیت اجرا می‌شود. این امتیاز مصرف‌شده قابل برگشت نیست.</DialogDescription></DialogHeader>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {reward?.kind === 'boost' ? <BoostTargets disabled={busy} onSelect={item => { setTarget(item); key.current = null; }} selected={target?.id ?? null} /> : <p className="text-sm leading-7">یک اعتبار شخصی و غیرقابل‌انتقال دریافت می‌کنید. اعتبار استفاده‌نشده تاریخ انقضا ندارد و پلن فعال را جایگزین نمی‌کند. پس از انتشار آگهی مصرف می‌شود؛ حذف آگهی منتشرشده اعتبار را برنمی‌گرداند.</p>}
      {target && <p className="text-sm font-medium">آگهی انتخاب‌شده: {target.label}</p>}
      <Button disabled={busy || loading || !catalog || catalog.balance < (reward?.cost ?? 0) || (reward?.kind === 'boost' && !target)} onClick={() => void redeem()}>{busy ? 'در حال ثبت…' : `تأیید مصرف ${number(reward?.cost ?? 0)} امتیاز`}</Button>
    </DialogContent></Dialog>
  </section>;
}
function BoostTargets({ disabled, onSelect, selected }: { disabled: boolean; onSelect: (item: BoostTarget) => void; selected: number | null }) {
  const [filter, setFilter] = useState<{ q: string; cursor: string | null }>({ q: '', cursor: null }), [revision, setRevision] = useState(0), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [data, setData] = useState<RewardPage<BoostTarget> | null>(null);
  if (useInputsChanged([filter, revision])) {
      setData(null);
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => { pointRewardsApi.targets(filter.cursor, filter.q, controller.signal).then(r => { if (!controller.signal.aborted) setData(r); }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); }); }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filter, revision]);
  return <div className="space-y-3"><Input aria-label="جست‌وجوی آگهی برای بوست" maxLength={100} placeholder="برند یا مدل آگهی شما" disabled={disabled} value={filter.q} onChange={e => setFilter({ cursor: null, q: e.target.value })} />
    {loading ? <p role="status">در حال دریافت آگهی‌ها…</p> : error ? <p role="alert">{error}<Button variant="outline" onClick={() => setRevision(v => v + 1)}>تلاش دوباره</Button></p> : data?.results.length === 0 ? <p className="text-sm text-muted-foreground">آگهی فعال و قابل بوستی با این شرایط ندارید.</p> : <div role="group" aria-label="انتخاب آگهی" className="grid gap-2">{data?.results.map(item => <Button type="button" variant={selected === item.id ? 'default' : 'outline'} disabled={disabled} key={item.id} aria-pressed={selected === item.id} className="h-auto min-h-10 justify-start whitespace-normal text-start" onClick={() => onSelect(item)}>{item.label} · {number(item.id)}</Button>)}</div>}
    <Pager data={data} section="targets" loading={loading || disabled} onCursor={cursor => setFilter(f => ({ ...f, cursor }))} />
  </div>;
}
function RedemptionHistory({ revision }: { revision: number }) {
  const [cursor, setCursor] = useState<string | null>(null), [data, setData] = useState<RewardPage<RewardReceipt> | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  if (useInputsChanged([revision])) {
      setCursor(null);
  }
  if (useInputsChanged([cursor, revision, retry])) {
      setData(null);
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    pointRewardsApi.history(cursor, controller.signal).then(r => { if (!controller.signal.aborted) setData(r); }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cursor, revision, retry]);
  return <Card role="region" aria-label="سابقه مصرف امتیاز"><CardHeader><CardTitle className="text-base">سابقهٔ مصرف امتیازها</CardTitle></CardHeader><CardContent>
    {loading ? <p role="status">در حال دریافت…</p> : error ? <p role="alert">{error}<Button variant="outline" onClick={() => setRetry(v => v + 1)}>تلاش دوباره</Button></p> : data?.results.length === 0 ? <p className="text-sm text-muted-foreground">هنوز امتیازی مصرف نکرده‌اید.</p> : <ul className="divide-y">{data?.results.map(item => <li key={item.id} className="space-y-2 py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><p className="font-medium">{item.label}</p><p className="text-amber-800">{number(item.cost)} امتیاز مصرف‌شده</p></div>{item.listing_label && <p className="break-words">{item.listing_label}</p>}<time className="text-xs text-muted-foreground" dateTime={item.created_at}>{new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.created_at))}</time></li>)}</ul>}
    <Pager data={data} section="history" loading={loading} onCursor={setCursor} />
  </CardContent></Card>;
}
