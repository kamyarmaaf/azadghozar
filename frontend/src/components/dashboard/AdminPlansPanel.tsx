'use client';
import { useEffect, useState } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getAdminPlan, getAdminPlans, type AdminPlan, type PlanFilters, type PlanKind, type PlanPage, type PlanRow } from '@/lib/admin-plans-api';

const tiers: Record<string, string> = { free: 'رایگان', standard: 'اتوگالری عادی', pro: 'اتوگالری حرفه‌ای', agency: 'نمایندگی' };
const statuses: Record<string, string> = { active: 'فعال', expired: 'پایان‌یافته', replaced: 'جایگزین‌شده', scheduled: 'شروع‌نشده' };
const number = (n: number) => n.toLocaleString('fa-IR');
const money = (n: number | null) => n === null ? 'رسید خرید ثبت نشده' : number(n)+' تومان';
const date = (value: string) => new Date(value).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' });
type Target = { id: number; kind: 'paid' | 'free' };

function usePlanPage(filters: PlanFilters) {
  const [data, setData] = useState<PlanPage | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify(filters);
  if (useInputsChanged([key, cursor, revision])) {
      setData(null);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    getAdminPlans(JSON.parse(key), cursor, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [key, cursor, revision]);
  return { data, error, setCursor, reload: () => setRevision(v => v+1) };
}

function PlanRows({ filters, onOpen }: { filters: PlanFilters; onOpen: (target: Target) => void }) {
  const { data, error, setCursor, reload } = usePlanPage(filters);
  return <div className="space-y-4">
    <div className="flex justify-between gap-3 text-xs text-muted-foreground"><p>حداکثر ۲۵ ردیف در هر صفحه · تاریخ‌ها به وقت تهران</p><Button size="sm" variant="outline" onClick={reload}>به‌روزرسانی</Button></div>
    {error && <p role="alert" className="text-sm text-red-700">{error} <Button size="sm" variant="outline" onClick={reload}>تلاش دوباره</Button></p>}
    {!data && !error && <p role="status">در حال دریافت اطلاعات…</p>}
    {data?.results.length === 0 && <p className="rounded-xl bg-[#f7f4ef] p-6 text-center text-sm">موردی با این فیلترها پیدا نشد.</p>}
    <div className="space-y-3">{data?.results.map(row => <PlanCard key={row.id} row={row} onOpen={onOpen} />)}</div>
    {data && <nav aria-label="صفحه‌بندی پلن‌ها و خریدها" className="flex justify-center gap-3"><Button variant="outline" disabled={!data.previous} onClick={() => setCursor(data.previous)}>قبلی</Button><Button variant="outline" disabled={!data.next} onClick={() => setCursor(data.next)}>بعدی</Button></nav>}
  </div>;
}

function PlanCard({ row, onOpen }: { row: PlanRow; onOpen?: (target: Target) => void }) {
  const purchase = 'plan_id' in row;
  return <article className="min-w-0 space-y-3 rounded-2xl border border-[#e6e0d8] bg-white p-4 text-sm">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-bold text-[#183B56]">{row.business?.name || row.user.name}</h3><p className="mt-1 break-words text-xs text-muted-foreground">{row.user.name} · {row.user.phone || row.user.username}</p></div><span className="rounded-full bg-[#f7f4ef] px-3 py-1 text-xs">{purchase ? 'وضعیت پلن: ' : ''}{statuses[row.status]}</span></div>
    <p>{purchase && row.kind === 'bundle' ? 'بسته ۵ اعتبار اضافه · پلن مربوط: ' : ''}{tiers[row.tier]} · {number(row.term_months)} ماهه · {money(purchase ? row.amount : row.paid_amount)}</p>
    {purchase ? <><p className="text-xs text-muted-foreground">رسید {number(row.id)} · {date(row.created_at)}</p><p className="text-xs leading-6">از اعتبار اولیه: {money(row.initial_debit)} · از شارژ آزمایشی: {money(row.sandbox_debit)}</p></> : <><p className="text-xs leading-6 text-muted-foreground">شروع: {date(row.starts_at)} · پایان: {date(row.ends_at)}</p>{row.quota && <p className="text-xs leading-6">آگهی باقی‌مانده: {number(row.quota.remaining)} از {number(row.quota.limit)} · بوست: {number(row.quota.boosts_remaining)} · پین: {number(row.quota.pins_remaining)}</p>}</>}
    {onOpen && <Button size="sm" variant="outline" onClick={() => onOpen({ id: purchase ? row.plan_id : row.id, kind: purchase ? 'paid' : row.kind })}>جزئیات پلن {number(purchase ? row.plan_id : row.id)}</Button>}
  </article>;
}

function PlanDetail({ target, onOpen, onClose }: { target: Target; onOpen: (target: Target) => void; onClose: () => void }) {
  const [data, setData] = useState<AdminPlan | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'history' | 'purchases'>('history');
  const [revision, setRevision] = useState(0);
  if (useInputsChanged([target.id, target.kind, revision])) {
      setData(null);
      setError('');
      setTab('history');
  }
  useEffect(() => {
    const controller = new AbortController();
    getAdminPlan(target.id, target.kind, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [target.id, target.kind, revision]);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>جزئیات پلن {number(target.id)}</DialogTitle><DialogDescription>وضعیت، سهمیهٔ جاری و سوابق ثبت‌شدهٔ خرید و جایگزینی</DialogDescription></DialogHeader>
    {error && <p role="alert" className="text-red-700">{error}<Button variant="outline" onClick={() => setRevision(v => v+1)}>تلاش دوباره</Button></p>}
    {!data && !error && <p role="status">در حال دریافت جزئیات…</p>}
    {data && <div className="space-y-5"><PlanCard row={data} />
      {data.business && <p className="text-xs leading-6 text-muted-foreground">وضعیت بررسی کسب‌وکار: {({ verified: 'تأییدشده', pending: 'در انتظار بررسی', rejected: 'ردشده', suspended: 'تعلیق‌شده' } as Record<string, string>)[data.business.verification_status]}. استفاده از امکانات کسب‌وکار به تأیید آن وابسته است.</p>}
      {data.quota && <p className="rounded-xl bg-[#f7f4ef] p-3 text-sm leading-7">سهمیه مصرف یا رزروشده: {number(data.quota.used)} · پایان سهمیهٔ جاری: {date(data.quota.cycle_ends_at)}. سهمیهٔ دورهٔ بعد جداگانه تخصیص می‌یابد.</p>}
      {(data.replaces_id || data.replaced_by_id) && <div className="flex flex-wrap gap-2">{data.replaces_id && <Button variant="outline" onClick={() => onOpen({ kind: 'paid', id: data.replaces_id! })}>پلن قبلی {number(data.replaces_id)}</Button>}{data.replaced_by_id && <Button variant="outline" onClick={() => onOpen({ kind: 'paid', id: data.replaced_by_id! })}>پلن جایگزین {number(data.replaced_by_id)}</Button>}</div>}
      <p className="text-xs leading-6 text-muted-foreground">جایگزینی با قیمت کامل انجام می‌شود؛ مبلغ و سهمیهٔ باقی‌ماندهٔ پلن قبلی برگشت یا انتقال ندارد.</p>
      <div className="flex gap-2"><Button variant={tab === 'history' ? 'default' : 'outline'} onClick={() => setTab('history')}>تاریخچهٔ پلن‌ها</Button>{target.kind === 'paid' && <Button variant={tab === 'purchases' ? 'default' : 'outline'} onClick={() => setTab('purchases')}>خریدهای مرتبط</Button>}</div>
      <PlanRows key={`${target.kind}:${target.id}:${tab}`} filters={tab === 'purchases' ? { kind: 'purchases', plan: data.id } : target.kind === 'free' ? { kind: 'free', user: data.user.id } : { kind: 'paid', business: data.business!.id }} onOpen={onOpen} />
    </div>}
  </DialogContent></Dialog>;
}

export function AdminPlansPanel() {
  const [kind, setKind] = useState<PlanKind>('paid');
  const [draft, setDraft] = useState(''); const [query, setQuery] = useState('');
  const [status, setStatus] = useState(''); const [tier, setTier] = useState(''); const [term, setTerm] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  useEffect(() => { const timer = window.setTimeout(() => setQuery(draft.trim()), 350); return () => window.clearTimeout(timer); }, [draft]);
  const filters = { kind, q: query, status, tier, term };
  return <section aria-label="مدیریت پلن‌ها و خریدها" className="space-y-5 rounded-2xl border border-[#e6e0d8] bg-white p-4 sm:p-6">
    <div><h2 className="text-xl font-bold text-[#183B56]">پلن‌ها و خریدها</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">مشاهدهٔ دوره‌ها، سهمیه و رسیدهای واقعی. این بخش اطلاعات مالی را تغییر نمی‌دهد.</p></div>
    <div className="flex flex-wrap gap-2">{([['paid', 'پلن‌های پولی'], ['free', 'دوره‌های رایگان'], ['purchases', 'خریدهای موفق']] as const).map(([value, title]) => <Button key={value} variant={kind === value ? 'default' : 'outline'} aria-pressed={kind === value} onClick={() => { setKind(value); setDraft(''); setQuery(''); setStatus(''); setTier(''); setTerm(''); }}>{title}</Button>)}</div>
    <div className="flex flex-wrap gap-3"><Input aria-label="جست‌وجوی پلن‌ها و خریدها" maxLength={100} className="w-full sm:max-w-sm" placeholder="نام، موبایل، نام کسب‌وکار یا شناسه رکورد" value={draft} onChange={e => setDraft(e.target.value)} />
      <select aria-label="وضعیت پلن" className="h-10 rounded-xl border bg-white px-3 text-sm" value={status} onChange={e => setStatus(e.target.value)}><option value="">همه وضعیت‌ها</option>{Object.entries(statuses).filter(([key]) => kind !== 'free' || key !== 'replaced').map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>
      {kind !== 'free' && <><select aria-label="سطح پلن" className="h-10 rounded-xl border bg-white px-3 text-sm" value={tier} onChange={e => setTier(e.target.value)}><option value="">همه سطوح</option>{Object.entries(tiers).filter(([key]) => key !== 'free').map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select><select aria-label="مدت پلن" className="h-10 rounded-xl border bg-white px-3 text-sm" value={term} onChange={e => setTerm(e.target.value)}><option value="">همه دوره‌ها</option>{[3, 6, 12].map(t => <option key={t} value={t}>{number(t)} ماهه</option>)}</select></>}
    </div>
    {kind === 'free' && <p className="text-xs leading-6 text-muted-foreground">دوره‌های رایگان ثبت‌شده نمایش داده می‌شوند. پلن فعال کسب‌وکار، در صورت وجود، در استفاده از سهمیه اولویت دارد.</p>}
    {kind === 'purchases' && <p className="text-xs leading-6 text-muted-foreground">خریدهای موفق اشتراک و بستهٔ اضافه؛ شارژ کیف پول را شامل نمی‌شود. اعتبار بستهٔ اضافه فقط تا پایان دورهٔ ۳۰روزهٔ جاری اشتراک است.</p>}
    <PlanRows key={JSON.stringify(filters)} filters={filters} onOpen={setTarget} />
    {target && <PlanDetail target={target} onOpen={setTarget} onClose={() => setTarget(null)} />}
  </section>;
}
