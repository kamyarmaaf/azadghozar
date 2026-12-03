'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { activateFreePlan, getFreePlan, type FreePlan } from '@/lib/subscriptions/free-plan';
import { useNavigation } from '@/stores/navigation';
import { getAuthSessionVersion } from '@/lib/api';

const date = (value: string | null | undefined) => value ? new Date(value).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' }) : '—';
const number = (value: number) => value.toLocaleString('fa-IR');

export function SellerSubscriptionPanel() {
  const navigate = useNavigation(s => s.navigateTo);
  const [plan, setPlan] = useState<FreePlan | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const action = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const session = getAuthSessionVersion();
  useEffect(() => () => action.current?.abort(), []);
  if (useInputsChanged([revision, session])) {
      setLoading(true);
      setError('');
      setPlan(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    getFreePlan(controller.signal).then(data => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setPlan(data); })
      .catch(e => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, session]);
  async function activate() {
    if (locked.current || loading || !plan || plan.active) return;
    locked.current = true; setBusy(true); setError(''); setNotice('');
    const controller = new AbortController(); action.current = controller;
    try {
      const data = await activateFreePlan(controller.signal);
      if (!controller.signal.aborted && session === getAuthSessionVersion()) { setPlan(data); setNotice('وضعیت اشتراک به‌روز شد؛ فعال‌سازی رایگان هزینه‌ای ندارد.'); }
    } catch (e) { if (!controller.signal.aborted && session === getAuthSessionVersion()) setError(e instanceof Error ? e.message : 'فعال‌سازی انجام نشد.'); }
    finally { locked.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  const business = plan?.plan === 'gallery';
  const name = business ? ({ standard: 'اتوگالری عادی', pro: 'اتوگالری حرفه‌ای', agency: 'نمایندگی آزادگذر' } as Record<string, string>)[plan.tier ?? 'standard'] : 'پلن رایگان یک‌ماهه';
  return <section aria-label="وضعیت اشتراک فروشنده" className="space-y-5 rounded-2xl border border-[#e6e0d8] bg-white p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-[#183B56]">اشتراک و سهمیهٔ من</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">وضعیت واقعی پلن، سهمیهٔ ثبت آگهی و تاریخ پایان دوره</p></div><Button variant="outline" size="sm" disabled={loading || busy} onClick={() => { setNotice(''); setRevision(v => v+1); }}><RefreshCw className="size-4" />به‌روزرسانی اشتراک</Button></div>
    {loading && <p role="status">در حال دریافت اشتراک…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {plan && !loading && <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f7f4ef] p-4"><h3 className="font-bold text-[#183B56]">{name}{business ? ` · ${number(plan.term_months ?? 3)} ماهه` : ''}</h3><span className="rounded-full border bg-white px-3 py-1 text-xs">{plan.active ? 'فعال' : plan.last_period ? 'پایان‌یافته' : 'فعال نشده'}</span></div>
      {plan.active ? <>
        <dl className="grid gap-3 sm:grid-cols-3">{[
          ['سهمیهٔ کل این دوره', number(plan.limit ?? 1)], ['آگهی باقی‌مانده', number(plan.remaining)],
          ['مصرف یا رزروشده', number(plan.used ?? Math.max(0, (plan.limit ?? 1)-plan.remaining))],
        ].map(([label, value]) => <div key={label} className="rounded-xl border p-4"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-2 text-2xl font-bold text-[#183B56]">{value}</dd></div>)}</dl>
        <dl className="grid gap-4 rounded-xl border p-4 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">شروع اشتراک</dt><dd className="mt-2">{date(plan.starts_at)}</dd></div><div><dt className="text-muted-foreground">پایان اشتراک</dt><dd className="mt-2">{date(plan.ends_at)}</dd></div>{business && <div className="sm:col-span-2"><dt className="text-muted-foreground">پایان سهمیهٔ ۳۰روزهٔ جاری</dt><dd className="mt-2">{date(plan.cycle_ends_at)}</dd></div>}</dl>
        {business ? <p className="text-sm leading-7 text-muted-foreground">این سهمیه متعلق به کسب‌وکار و بین اعضای مجاز مشترک است. بوست باقی‌مانده: {number(plan.boosts_remaining ?? 0)} · پین باقی‌مانده: {number(plan.pins_remaining ?? 0)}. خرید و تمدید اشتراک توسط مالک کسب‌وکار انجام می‌شود.</p> : <p className="text-sm leading-7 text-muted-foreground">{plan.reserved ? 'سهمیه برای آگهی در انتظار بررسی رزرو شده است.' : plan.consumed ? 'سهمیهٔ این دوره مصرف شده است؛ حذف آگهی آن را برنمی‌گرداند.' : 'در این دوره یک آگهی می‌توانید ثبت کنید.'} این پلن بوست و پین رایگان ندارد. هر آگهی حداکثر ۳۰ روز از انتشار نمایش داده می‌شود.</p>}
        {plan.remaining === 0 && <p className="text-sm leading-7 text-amber-800">{business ? 'برای افزایش سهمیه، مالک کسب‌وکار می‌تواند بستهٔ اعتبار اضافه تهیه کند.' : 'برای سهمیهٔ جدید باید تا پایان دوره صبر کنید؛ فعال‌سازی زودهنگام، سهمیه را تازه نمی‌کند.'}</p>}
      </> : <div className="space-y-3 rounded-xl border p-4 text-sm leading-7">
        {plan.last_period ? <><p>دورهٔ قبلی پایان یافته است. برای دریافت سهمیهٔ جدید، پلن رایگان را دوباره فعال کنید.</p><p className="text-muted-foreground">شروع دورهٔ قبلی: {date(plan.last_period.starts_at)}<br />پایان دورهٔ قبلی: {date(plan.last_period.ends_at)}</p></> : <p>هنوز پلنی فعال نکرده‌اید. با فعال‌سازی رایگان، یک سهمیهٔ ثبت آگهی برای ۳۰ روز دریافت می‌کنید.</p>}
        <Button disabled={busy} onClick={() => void activate()}>{busy && <Loader2 className="size-4 animate-spin" />}{busy ? 'در حال فعال‌سازی…' : plan.last_period ? 'فعال‌سازی دورهٔ رایگان جدید' : 'فعال‌سازی رایگان یک‌ماهه'}</Button>
      </div>}
      {(plan.point_credits_remaining ?? 0) > 0 && <p className="text-sm leading-7">اعتبار پاداش شخصی قابل استفاده: {number(plan.point_credits_remaining ?? 0)}. این اعتبار علاوه بر سهمیهٔ عادی شماست.</p>}
      <div className="flex flex-wrap gap-3">{plan.active && plan.remaining > 0 && <Button onClick={() => navigate('sell')}>ثبت آگهی با سهمیهٔ موجود</Button>}{!business && plan.active && plan.listing_id && <Button variant="outline" onClick={() => navigate('sell', { vehicleId: plan.listing_id })}>ویرایش آگهی این دوره</Button>}<Button variant="outline" onClick={() => navigate('seller-dashboard', { section: 'listings' })}>مدیریت آگهی‌های من</Button><Button variant="outline" onClick={() => navigate('tariffs')}>مشاهده تعرفه‌ها</Button></div>
    </>}
  </section>;
}
