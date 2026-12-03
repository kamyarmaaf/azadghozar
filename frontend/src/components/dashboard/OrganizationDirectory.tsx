'use client';
import { useEffect, useRef, useState } from 'react';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { operations, type Page } from '@/lib/operations-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { formatPrice } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const initial = { q: '', city: '', free_zone: '', plate_type: '', price_min: '', price_max: '', year_min: '', year_max: '', business_kind: '', verification_status: '', license_state: '', ordering: 'newest' };
type Field = keyof typeof initial;
type Row = Record<string, string | number | null>;
const dates = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'Asia/Tehran' });
const labels: Record<string, string> = { id: 'شناسه', name: 'نام', kind: 'نوع مجموعه', city: 'شهر', province: 'استان', verification_status: 'وضعیت بررسی', license_number: 'شماره مجوز ثبت‌شده', license_issuer: 'مرجع صادرکننده', license_expires_at: 'تاریخ اعتبار ثبت‌شده', brand_name: 'برند', model_name: 'مدل', free_zone: 'منطقه آزاد', plate_type: 'نوع پلاک', production_year: 'سال ساخت', price: 'قیمت', status: 'وضعیت' };
const values: Record<string, string> = { verified: 'تأییدشده', pending: 'در انتظار بررسی', rejected: 'ردشده', suspended: 'تعلیق‌شده', active: 'فعال', gallery: 'نمایشگاه', agency: 'نمایندگی', free_zone: 'منطقه آزاد', temporary_import: 'گذر موقت', national: 'پلاک ملی' };

export function OrganizationDirectory({ kind }: { kind: 'listings' | 'businesses' }) {
  const [data, setData] = useState<Page<Row> | null>(null), [query, setQuery] = useState({ ...initial, page: 1 });
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const session = useRef(getAuthSessionVersion()).current;
  const controller = useRef<AbortController | null>(null);
  const listing = kind === 'listings';
  useEffect(() => {
    const request = new AbortController(); controller.current = request;
    setLoading(true); setData(null); setError('');
    const params = new URLSearchParams({ page: String(query.page) });
    const fields: Field[] = ['q', 'city', 'ordering', ...(listing ? ['free_zone', 'plate_type', 'price_min', 'price_max', 'year_min', 'year_max'] as Field[] : ['business_kind', 'verification_status', 'license_state'] as Field[])];
    fields.forEach(key => { if (query[key]) params.set(key, query[key]); });
    const timer = setTimeout(() => {
      void operations<Page<Row>>(`organization/${kind}/?${params}`, { signal: request.signal }).then(result => {
        if (!request.signal.aborted && session === getAuthSessionVersion()) setData(result);
      }).catch(failure => {
        if (request.signal.aborted || session !== getAuthSessionVersion()) return;
        if (failure instanceof ApiError && failure.status === 404 && query.page > 1) setQuery(q => ({ ...q, page: q.page - 1 }));
        else setError(failure instanceof Error ? failure.message : 'دریافت اطلاعات انجام نشد.');
      }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    }, 300);
    return () => { clearTimeout(timer); request.abort(); };
  }, [kind, listing, query, revision, session]);
  function change(patch: Partial<typeof query>) {
    controller.current?.abort(); setLoading(true); setData(null); setError('');
    setQuery(current => ({ ...current, page: 1, ...patch }));
  }
  const text = (field: Field, label: string, placeholder = '', numeric = false) => <label className="min-w-0 space-y-2 text-sm" htmlFor={`org-${kind}-${field}`}><span>{label}</span><Input id={`org-${kind}-${field}`} value={query[field]} maxLength={numeric ? 19 : 100} placeholder={placeholder} inputMode={numeric ? 'numeric' : 'text'} onChange={e => change({ [field]: numeric ? normalizeAuthDigits(e.target.value).replace(/[,٬\s]/g, '') : normalizeAuthDigits(e.target.value) })} /></label>;
  const select = (field: Field, label: string, options: [string, string][]) => <label className="min-w-0 space-y-2 text-sm" htmlFor={`org-${kind}-${field}`}><span>{label}</span><select id={`org-${kind}-${field}`} className="h-10 w-full min-w-0 rounded-md border bg-white px-3 text-sm" value={query[field]} onChange={e => change({ [field]: e.target.value })}>{options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>;
  const filtered = (Object.keys(initial) as Field[]).some(key => query[key] !== initial[key]);
  function display(key: string, value: Row[string]) {
    if (value === null || value === '') return 'ثبت نشده';
    if (key === 'price' && typeof value === 'number') return formatPrice(value);
    if (key === 'license_expires_at' && typeof value === 'string') return dates.format(new Date(value+'T12:00:00Z'));
    return values[String(value)] || (typeof value === 'number' ? value.toLocaleString('fa-IR') : value);
  }
  return <section aria-label={listing ? 'فهرست آگهی‌های سازمانی' : 'فهرست مجموعه‌های سازمانی'} className="min-w-0 space-y-4" aria-busy={loading}>
    <div className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5"><h2 className="text-lg font-bold">{listing ? 'فهرست آگهی‌های فعال' : 'فهرست مجموعه‌ها'}</h2>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {text('q', 'جست‌وجو', listing ? 'برند، مدل، شهر، منطقه یا شناسه آگهی' : 'نام، شهر، شماره مجوز یا شناسه مجموعه')}
        {text('city', 'شهر', 'مثلاً تهران')}
        {listing ? <>{text('free_zone', 'منطقه آزاد', 'مثلاً کیش')}{select('plate_type', 'نوع پلاک', [['', 'همه انواع پلاک'], ['free_zone', 'منطقه آزاد'], ['temporary_import', 'گذر موقت'], ['national', 'پلاک ملی']])}</> : <>
          {select('business_kind', 'نوع مجموعه', [['', 'همه مجموعه‌ها'], ['gallery', 'نمایشگاه'], ['agency', 'نمایندگی']])}
          {select('verification_status', 'وضعیت بررسی', [['', 'همه وضعیت‌ها'], ['pending', 'در انتظار بررسی'], ['verified', 'تأییدشده'], ['rejected', 'ردشده'], ['suspended', 'تعلیق‌شده']])}
          {select('license_state', 'تاریخ اعتبار مدرک', [['', 'همه تاریخ‌ها'], ['expired', 'تاریخ گذشته'], ['current', 'تاریخ نگذشته'], ['undated', 'بدون تاریخ اعتبار']])}
        </>}
        {select('ordering', 'مرتب‌سازی', listing ? [['newest', 'جدیدترین'], ['oldest', 'قدیمی‌ترین'], ['cheapest', 'ارزان‌ترین'], ['priciest', 'گران‌ترین'], ['newest-year', 'سال ساخت جدیدتر']] : [['newest', 'جدیدترین'], ['oldest', 'قدیمی‌ترین'], ['name', 'نام مجموعه']])}
      </div>
      {listing && <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-medium">بازهٔ قیمت و سال ساخت</summary><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{text('price_min', 'حداقل قیمت (تومان)', '', true)}{text('price_max', 'حداکثر قیمت (تومان)', '', true)}{text('year_min', 'حداقل سال ساخت', 'مثلاً ۲۰۲۰', true)}{text('year_max', 'حداکثر سال ساخت', 'مثلاً ۲۰۲۵', true)}</div></details>}
      <div className="flex flex-wrap items-center gap-3"><Button variant="outline" disabled={loading} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی</Button>{filtered && <Button variant="outline" onClick={() => change({ ...initial })}>پاک‌کردن فیلترها</Button>}</div>
      <p className="text-xs leading-6 text-muted-foreground">{listing ? 'فهرست آگهی‌های فعال؛ جست‌وجو و فیلتر روی کل فهرست انجام می‌شود. حداکثر ۲۰ ردیف در هر صفحه.' : 'تاریخ اعتبار بر اساس اطلاعات ثبت‌شده است و استعلام رسمی اعتبار مجوز محسوب نمی‌شود. حداکثر ۲۰ ردیف در هر صفحه.'}</p>
    </div>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<Button variant="outline" className="mr-2" disabled={loading} onClick={() => setRevision(value => value + 1)}>تلاش دوباره</Button></div>}
    {loading && <p role="status">در حال دریافت…</p>}
    {data && <><p role="status" className="text-sm">{data.count.toLocaleString('fa-IR')} مورد مطابق فیلترها</p>{!data.results.length && <p className="rounded-xl border bg-white p-6 text-sm">موردی مطابق فیلترها پیدا نشد.</p>}<div className="grid min-w-0 gap-4 sm:grid-cols-2">{data.results.map(row => <article key={row.id} className="min-w-0 rounded-xl border bg-white p-4"><dl className="space-y-2">{Object.entries(row).map(([key, value]) => <div key={key} className="flex flex-wrap justify-between gap-3 text-sm"><dt className="text-muted-foreground">{labels[key] || key}</dt><dd className="min-w-0 max-w-full break-words">{display(key, value)}</dd></div>)}</dl></article>)}</div></>}
    <nav aria-label="صفحه‌بندی فهرست سازمانی" className="flex flex-wrap items-center gap-3"><Button variant="outline" disabled={query.page === 1 || loading} onClick={() => change({ page: query.page - 1 })}>قبلی</Button><span className="text-sm">صفحه {query.page.toLocaleString('fa-IR')}</span><Button variant="outline" disabled={!data?.next || loading || Boolean(error)} onClick={() => change({ page: query.page + 1 })}>بعدی</Button></nav>
  </section>;
}
