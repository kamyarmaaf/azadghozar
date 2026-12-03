'use client';
import { useEffect, useRef, useState } from 'react';
import { useClock } from '@/hooks/use-clock';
import { apiRequest, ApiError } from '@/lib/api';
import { useNavigation } from '@/stores/navigation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { toPersianNumber } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { planTerms, subscriptionPlans, type PlanTerm } from '@/lib/subscriptions/catalog';

type PaidTier = 'standard' | 'pro' | 'agency';
interface PlanStatus { active: boolean; plan_id?: number; tier?: PaidTier; term_months?: PlanTerm; ends_at?: string; cycle_ends_at?: string; remaining?: number; boosts_remaining?: number; pins_remaining?: number; point_credits_remaining?: number }
export function GalleryPlanPanel() {
  const isOwner = useAuth(s => s.currentUser?.businessAccess?.is_owner);
  const isAgency = useAuth(s => s.currentUser?.businessAccess?.kind === 'agency');
  const navigate = useNavigation(s => s.navigateTo);
  const requestedTier = useNavigation(s => s.pageData?.tier);
  const requestedTerm = useNavigation(s => s.pageData?.term);
  const [selectedTier, setSelectedTier] = useState<PaidTier>(isAgency ? 'agency' : requestedTier === 'pro' ? 'pro' : 'standard');
  const [term, setTerm] = useState<PlanTerm>(planTerms.includes(Number(requestedTerm) as PlanTerm) ? Number(requestedTerm) as PlanTerm : 3);
  const [plan, setPlan] = useState<PlanStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<'plan' | 'bundle' | null>(null);
  const [shortfall, setShortfall] = useState<{ amount: number; tier: PaidTier; term: PlanTerm } | null>(null);
  const keys = useRef<Record<string, string>>({});
  const tier = isAgency ? 'agency' : selectedTier;
  const offer = subscriptionPlans.find(p => p.id === (tier === 'standard' ? 'gallery' : tier === 'pro' ? 'gallery_pro' : 'agency'))!;
  const price = offer.prices[term].toLocaleString('fa-IR');
  const activeTerm = plan?.term_months ?? 3;
  const ranks = { standard: 0, pro: 1, agency: 2 };
  const higher = !plan?.active || (ranks[tier] >= ranks[plan.tier ?? 'standard'] && term >= activeTerm && (tier !== plan.tier || term !== activeTerm));
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<PlanStatus>('/businesses/me/gallery-plan/', { authenticated: true, signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setPlan(data);
      if (data.active) {
        if (!requestedTier) setSelectedTier(data.tier ?? 'standard');
        if (!requestedTerm) setTerm(data.term_months ?? 3);
      }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [requestedTier, requestedTerm]);
  async function buy() {
    if (!selected || busy) return;
    setBusy(true); setError(''); setShortfall(null);
    const buyingTier = selected === 'bundle' ? plan?.tier ?? tier : tier;
    const replacing = selected === 'plan' && plan?.active ? plan.plan_id : undefined;
    const key = `${selected}:${buyingTier}:${term}:${replacing ?? ''}`;
    keys.current[key] ||= crypto.randomUUID();
    try {
      const result = await apiRequest<PlanStatus>('/businesses/me/gallery-plan/', { authenticated: true, method: 'POST', headers: { 'Idempotency-Key': keys.current[key] }, body: JSON.stringify({ kind: selected, tier: buyingTier, ...(selected === 'plan' ? { term_months: term, ...(replacing ? { replace_plan_id: replacing } : {}) } : {}) }) });
      setPlan(result); setSelectedTier(result.tier ?? buyingTier); setTerm(result.term_months ?? term); delete keys.current[key]; setSelected(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خرید انجام نشد.');
      if (e instanceof ApiError && e.status === 402) { setShortfall({ amount: Number((e.payload as {required_topup: string}).required_topup), tier: buyingTier, term: selected === 'bundle' ? activeTerm : term }); setSelected(null); }
    } finally { setBusy(false); }
  }
  return <section dir="rtl" className="space-y-5 rounded-2xl border bg-white p-6">
    <h2 className="text-xl font-bold text-[#183B56]">{tier === 'agency' ? 'نمایندگی آزادگذر؛ بالاترین سطح همکاری' : tier === 'pro' ? 'اتوگالری حرفه‌ای؛ فروش هوشمندتر' : 'اتوگالری؛ شروع حرفه‌ای فروش'}</h2>
    {!isAgency && <label className="flex flex-wrap items-center gap-3 text-sm">انتخاب پلن<select className="rounded-xl border bg-white p-2" value={selectedTier} disabled={busy} onChange={e => setSelectedTier(e.target.value as PaidTier)}><option value="standard" disabled={plan?.active && plan.tier === 'pro'}>عادی</option><option value="pro">حرفه‌ای</option></select></label>}
    <label className="flex flex-wrap items-center gap-3 text-sm">مدت اشتراک<select className="rounded-xl border bg-white p-2" value={term} disabled={busy} onChange={e => setTerm(Number(e.target.value) as PlanTerm)}>{planTerms.map(t => <option key={t} value={t} disabled={plan?.active && t < activeTerm}>{toPersianNumber(t)} ماهه</option>)}</select></label>
    <p className="text-sm leading-7">اشتراک {toPersianNumber(term * 30)}روزه، {price} تومان از کیف پول · هر ۳۰ روز، {tier === 'agency' ? '۲۸ آگهی + ۱۰ هدیه، ۱۵ بوست و ۱۰ پین ۲۴ساعته' : tier === 'pro' ? '۲۰ آگهی + ۵ هدیه و ۶ بوست' : '۱۵ آگهی + ۳ هدیه و ۳ بوست'} با تأیید شما. هر آگهی از زمان انتشار تا ۳۰ روز نمایش دارد.</p>
    {tier !== 'standard' && <p className="text-sm leading-7">عنوان پیشنهادی قابل ویرایش، شاخص کامل‌بودن اطلاعات، درخواست فروش فوری، حداکثر ۱۰ تصویر و ۲ ویدیو. گزارش عملکرد از بخش آمار پنل در دسترس است. نشان تأیید فقط پس از بررسی مدیر فعال می‌شود.</p>}
    {tier === 'agency' && plan?.active && <p className="rounded-xl border p-3 text-sm">پین باقی‌مانده این ماه: {toPersianNumber(plan.pins_remaining ?? 0)}</p>}
    {plan?.active && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-7 text-amber-950">انتخاب سطح بالاتر یا مدت طولانی‌تر، با پرداخت کامل قیمت پلن جدید انجام می‌شود. پلن قبلی همان لحظه پایان می‌یابد؛ مبلغ یا سهمیهٔ باقی‌مانده برگردانده یا منتقل نمی‌شود. دورهٔ جدید از زمان خرید شروع می‌شود. کاهش سطح یا مدت در میانهٔ دوره مجاز نیست.</p>}
    <p className="text-sm text-muted-foreground">سهمیه بین اعضای مجاز گالری مشترک است؛ اعتبار اضافه و بوست استفاده‌نشده به ماه بعد منتقل نمی‌شود.</p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!plan && !error && <p role="status">در حال دریافت اشتراک…</p>}
    {plan?.active && <div className="space-y-2 rounded-xl bg-[#F7F5F0] p-4"><p>پلن فعال: {plan.tier === 'agency' ? 'نمایندگی' : plan.tier === 'pro' ? 'حرفه‌ای' : 'عادی'} · {toPersianNumber(activeTerm)} ماهه</p><p>اشتراک فعال تا {new Date(plan.ends_at!).toLocaleDateString('fa-IR')}</p>{(plan.point_credits_remaining ?? 0) > 0 && <p className="text-sm">اعتبار پاداش شخصی در سهمیهٔ شما: {toPersianNumber(plan.point_credits_remaining ?? 0)}</p>}<p>آگهی باقی‌مانده: {toPersianNumber(plan.remaining ?? 0)} · بوست باقی‌مانده: {toPersianNumber(plan.boosts_remaining ?? 0)}</p><p className="text-sm">پایان سهمیه این ماه: {new Date(plan.cycle_ends_at!).toLocaleDateString('fa-IR')}</p></div>}
    {plan && isOwner && <div className="flex flex-wrap gap-3">{higher && <Button disabled={busy} onClick={() => { setShortfall(null); setError(''); setSelected('plan'); }}>{plan.active ? 'جایگزینی با پلن بالاتر' : `خرید پلن ${toPersianNumber(term)}ماهه · ${price} تومان`}</Button>}{plan.active && <Button variant="outline" disabled={busy} onClick={() => { setShortfall(null); setError(''); setSelected('bundle'); }}>خرید ۵ اعتبار اضافه · ۳٬۰۰۰٬۰۰۰ تومان</Button>}</div>}
    {plan && !isOwner && <p className="text-sm text-muted-foreground">خرید اشتراک و اعتبار اضافه توسط مالک گالری انجام می‌شود.</p>}
    {shortfall !== null && <div className="space-y-3"><p>کسری موجودی: {shortfall.amount.toLocaleString('fa-IR')} تومان</p><Button onClick={() => navigate('wallet', { amount: Math.max(1000, shortfall.amount), returnTo: isAgency ? 'agency-plan' : 'gallery-plan', tier: shortfall.tier, term: shortfall.term })}>شارژ کسری یا مبلغ دلخواه</Button></div>}
    <Dialog open={selected !== null} onOpenChange={open => { if (!open && !busy) setSelected(null); }}><DialogContent dir="rtl"><DialogHeader><DialogTitle>{selected === 'plan' && plan?.active ? 'تأیید جایگزینی پلن فعال' : 'تأیید خرید از کیف پول'}</DialogTitle><DialogDescription>{selected === 'plan' ? `${price} تومان برای اشتراک ${toPersianNumber(term * 30)}روزه` : '۳٬۰۰۰٬۰۰۰ تومان برای ۵ اعتبار تا پایان ماه جاری اشتراک'} از موجودی قابل‌مصرف کیف پول کسر می‌شود.{selected === 'plan' && plan?.active && ' با این تأیید، پلن قبلی فوراً پایان می‌یابد و پلن جدید از همین لحظه با سهمیه جدید آغاز می‌شود. هیچ مبلغ، زمان یا سهمیه‌ای از پلن قبلی بازگردانده یا منتقل نمی‌شود؛ قیمت کامل دریافت می‌شود، نه مابه‌التفاوت.'}</DialogDescription></DialogHeader>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<Button disabled={busy} onClick={() => void buy()}>{busy ? 'در حال ثبت…' : 'تأیید برداشت و خرید'}</Button></DialogContent></Dialog>
  </section>;
}

export function GalleryBoostButton({ id, publishedAt, active, action = 'boost' }: { id: number; publishedAt: string | null; active: boolean; action?: 'boost' | 'pin' }) {
  const [armed, setArmed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  const now = useClock();
  const suggested = publishedAt && now - new Date(publishedAt).getTime() >= 15 * 86400000;
  async function send() {
    if (!armed) { setArmed(true); return; }
    if (busy) return;
    setBusy(true); key.current ||= crypto.randomUUID();
    try {
      await apiRequest(`/businesses/me/listings/${id}/${action}/`, { authenticated: true, method: 'POST', headers: { 'Idempotency-Key': key.current }, body: JSON.stringify({ confirmed: true }) });
      setMessage(action === 'pin' ? 'پین فعال شد؛ حداکثر ۲۴ ساعت تا پیش از انقضای آگهی' : 'بوست انجام شد'); setArmed(false); key.current = null;
    } catch (e) { setMessage(e instanceof Error ? e.message : 'بوست انجام نشد.'); }
    finally { setBusy(false); }
  }
  if (!active) return null;
  return <div className="max-w-52 space-y-1"><Button variant="outline" size="sm" disabled={busy} onClick={() => void send()}>{busy ? 'در حال ثبت…' : armed ? (action === 'pin' ? 'تأیید مصرف ۱ پین' : 'تأیید مصرف ۱ بوست') : action === 'pin' ? 'پین ۲۴ساعته' : suggested ? 'پیشنهاد بوست · ۱۵ روز گذشته' : 'بوست آگهی'}</Button>{armed && <button type="button" className="mx-2 text-xs" onClick={() => setArmed(false)}>انصراف</button>}{message && <p role="status" className="text-xs leading-5">{message}</p>}</div>;
}
