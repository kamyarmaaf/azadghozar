'use client';

import { useEffect, useRef, useState } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { invalidateCatalogOptions } from '@/hooks/use-catalog-options';
import { useAuth } from '@/stores/auth';
import { ApiError, getAuthSessionVersion, resolveMediaUrl } from '@/lib/api';
import { catalogKinds, catalogTitle, fetchAdminCatalog, fetchCatalogSchema, reloadCatalogRecord, saveCatalogRecord, type CatalogKind, type CatalogPage, type CatalogParent, type CatalogQuery, type CatalogRow } from '@/lib/admin-catalog-api';
import type { ContentField } from '@/lib/content-editor-form';
import { CatalogParentLookup } from './CatalogParentLookup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OptimizedImage } from '@/components/ui/optimized-image';

const labels: Record<string, string> = { name: 'نام', name_fa: 'نام فارسی', slug: 'نامک انگلیسی', country: 'کشور سازنده', logo: 'لوگوی برند', banner: 'بنر برند', is_active: 'فعال باشد', sort_order: 'ترتیب نمایش', body_type: 'کلاس بدنهٔ مدل', production_start_year: 'شروع تولید (میلادی)', production_end_year: 'پایان تولید (میلادی)', engine_displacement_cc: 'حجم موتور (سی‌سی)', power_hp: 'قدرت (اسب بخار)', torque_nm: 'گشتاور (نیوتن‌متر)', transmission: 'گیربکس', fuel_type: 'سوخت', drivetrain: 'محور محرک' };
const choices: Record<string, string> = { sedan: 'سدان', hatchback: 'هاچ‌بک', suv: 'شاسی‌بلند', crossover: 'کراس‌اوور', coupe: 'کوپه', convertible: 'کروک', wagon: 'استیشن', pickup: 'وانت', van: 'ون', minivan: 'مینی‌ون', other: 'سایر', manual: 'دستی', automatic: 'اتوماتیک', cvt: 'CVT', dct: 'دوکلاچه', amt: 'AMT', gasoline: 'بنزین', diesel: 'دیزل', hybrid: 'هیبرید', phev: 'هیبرید شارژی', electric: 'برقی', cng: 'گاز', fwd: 'جلو', rwd: 'عقب', awd: 'تمام‌چرخ', '4wd': 'دو دیفرانسیل' };
type Context = { kind: CatalogKind; parent?: CatalogParent };
const initialQuery: CatalogQuery = { page: 1, q: '', active: '', ordering: '' };

export function AdminCatalogPanel() {
  const user = useAuth(state => state.currentUser);
  const [context, setContext] = useState<Context>({ kind: 'brands' });
  const [busy, setBusy] = useState(false);
  if (useInputsChanged([user?.id])) { setBusy(false); setContext({ kind: 'brands' }); }
  if (!user || user.role !== 'admin') return <p role="alert">دسترسی به مدیریت کاتالوگ مجاز نیست.</p>;
  return <section className="min-w-0 space-y-5">
    <h2 className="text-xl font-bold">مدیریت کاتالوگ خودرو</h2>
    <div className="flex flex-wrap gap-2">{Object.entries(catalogKinds).map(([kind, label]) => <Button key={kind} type="button" disabled={busy} aria-pressed={kind === context.kind} variant={kind === context.kind ? 'default' : 'outline'} onClick={() => setContext({ kind: kind as CatalogKind })}>{label}</Button>)}</div>
    {context.parent && <div className="flex flex-wrap items-center gap-3 text-sm"><span>زیرمجموعهٔ {context.parent.label}</span><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setContext({ kind: context.kind })}>نمایش همهٔ {catalogKinds[context.kind]}</Button></div>}
    <CatalogEditor key={`${user.id}:${context.kind}:${context.parent?.id || 0}`} context={context} onBusy={setBusy} onNavigate={setContext} />
  </section>;
}

function CatalogEditor({ context, onBusy, onNavigate }: { context: Context; onBusy: (busy: boolean) => void; onNavigate: (context: Context) => void }) {
  const { kind } = context;
  const [query, setQuery] = useState<CatalogQuery>(initialQuery);
  const [data, setData] = useState<CatalogPage | null>(null), [fields, setFields] = useState<Record<string, ContentField>>({});
  const [selected, setSelected] = useState<CatalogRow | null>(null), [creating, setCreating] = useState(false);
  const [parent, setParent] = useState<CatalogParent | null>(context.parent || null);
  const [revision, setRevision] = useState(0), [editorRevision, setEditorRevision] = useState(0);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(''), [error, setError] = useState(''), [message, setMessage] = useState(''), [stale, setStale] = useState(false);
  const schema = useRef<Record<string, ContentField> | null>(null), lock = useRef(false), alive = useRef(true), detail = useRef<AbortController | null>(null);
  const session = getAuthSessionVersion();
  const relation = kind === 'models' ? 'brand' : kind === 'trims' ? 'vehicle_model' : '';
  useEffect(() => { alive.current = true; return () => { alive.current = false; detail.current?.abort(); }; }, []);
  if (useInputsChanged([query, revision, session])) { setData(null); setLoading(true); setLoadError(''); }
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      Promise.all([fetchAdminCatalog(kind, { ...query, parent: context.parent?.id }, controller.signal), schema.current ? Promise.resolve(schema.current) : fetchCatalogSchema(kind, controller.signal)])
        .then(([page, metadata]) => {
          if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
          setData(page); setFields(metadata); schema.current = metadata;
        }).catch(reason => {
          if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
          if (reason instanceof ApiError && reason.status === 404 && query.page > 1) setQuery(value => ({ ...value, page: value.page - 1 }));
          else setLoadError(reason instanceof Error ? reason.message : 'دریافت کاتالوگ انجام نشد.');
        }).finally(() => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setLoading(false); });
    }, query.q.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [kind, context.parent?.id, query, revision, session]);
  function close() { detail.current?.abort(); setSelected(null); setCreating(false); setStale(false); setError(''); setRefreshing(false); }
  function edit(row: CatalogRow | null) {
    detail.current?.abort(); setSelected(row); setCreating(!row); setStale(false); setError(''); setMessage(''); setRefreshing(false); setEditorRevision(value => value + 1);
    setParent(row && relation ? { id: Number(row[relation]), label: String(row.brand_name && kind === 'models' ? row.brand_name : row.model_name || '') } : context.parent || null);
  }
  async function refreshEditor() {
    if (!selected || refreshing) return;
    const controller = new AbortController(); detail.current = controller; setRefreshing(true); setError('');
    try { const row = await reloadCatalogRecord(kind, selected, controller.signal); if (!controller.signal.aborted && session === getAuthSessionVersion()) { setSelected(row); setStale(false); setEditorRevision(value => value + 1); } }
    catch (reason) { if (!controller.signal.aborted && session === getAuthSessionVersion()) setError(reason instanceof Error ? reason.message : 'بازخوانی رکورد انجام نشد.'); }
    finally { if (!controller.signal.aborted && session === getAuthSessionVersion()) setRefreshing(false); }
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || stale || refreshing || session !== getAuthSessionVersion()) return;
    const form = new FormData(event.currentTarget);
    if (relation && !selected && !parent) { setError('ابتدا والد این رکورد را انتخاب کنید.'); return; }
    if (relation && parent) form.set(relation, String(parent.id));
    for (const [key, field] of Object.entries(fields)) {
      if (field.read_only || key === 'id') { form.delete(key); continue; }
      if (field.type === 'boolean') form.set(key, form.has(key) ? 'true' : 'false');
      const value = form.get(key);
      if (value instanceof File) {
        if (!value.size) form.delete(key);
        else if (value.size > (key === 'logo' ? 5 : 10) * 1024 * 1024 || !/\.(jpe?g|png|webp|gif)$/i.test(value.name)) { setError('تصویر JPEG، PNG، WebP یا GIF انتخاب کنید؛ حداکثر لوگو ۵ و بنر ۱۰ مگابایت است.'); return; }
      }
      if (!selected && !field.required && value === '') form.delete(key);
    }
    lock.current = true; setSaving(true); onBusy(true); setError(''); setMessage('');
    try {
      await saveCatalogRecord(kind, selected, form);
      invalidateCatalogOptions();
      if (!alive.current || session !== getAuthSessionVersion()) return;
      close(); setMessage('تغییرات کاتالوگ ذخیره شد.'); if (creating) setQuery(value => ({ ...value, page: 1 })); setRevision(value => value + 1);
    } catch (reason) { if (alive.current && session === getAuthSessionVersion()) { setStale(reason instanceof ApiError && reason.status === 409); setError(reason instanceof Error ? reason.message : 'ذخیرهٔ کاتالوگ انجام نشد.'); } }
    finally { lock.current = false; if (alive.current && session === getAuthSessionVersion()) { setSaving(false); onBusy(false); } }
  }
  return <div role="region" aria-label={`مدیریت ${catalogKinds[kind]}`} className="min-w-0 space-y-4">
    <p className="text-xs leading-6 text-muted-foreground">تغییرات کاتالوگ، اطلاعات آگهی‌های قبلی را بازنویسی نمی‌کند. نام‌های استفاده‌شده، نامک و والد رکورد ثبت‌شده برای حفظ ارتباط‌ها ثابت‌اند؛ برای کنارگذاشتن گزینه‌ها از غیرفعال‌کردن استفاده کنید. نمایش مدل و تیپ به فعال‌بودن والد هم وابسته است.</p>
    <div className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
      <label className="grid gap-2 text-sm">جست‌وجو<Input aria-label="جست‌وجوی کاتالوگ" placeholder="نام، نام فارسی یا نام والد" maxLength={100} disabled={saving} value={query.q} onChange={event => setQuery(value => ({ ...value, page: 1, q: event.target.value }))} /></label>
      <label className="grid gap-2 text-sm">وضعیت<select aria-label="وضعیت کاتالوگ" className="h-10 rounded-lg border px-2" disabled={saving} value={query.active} onChange={event => setQuery(value => ({ ...value, page: 1, active: event.target.value as CatalogQuery['active'] }))}><option value="">همه وضعیت‌ها</option><option value="true">فعال</option><option value="false">غیرفعال</option></select></label>
      <label className="grid gap-2 text-sm">ترتیب<select aria-label="ترتیب کاتالوگ" className="h-10 rounded-lg border px-2" disabled={saving} value={query.ordering} onChange={event => setQuery(value => ({ ...value, page: 1, ordering: event.target.value as CatalogQuery['ordering'] }))}><option value="">ترتیب نمایش</option><option value="newest">جدیدترین</option><option value="oldest">قدیمی‌ترین</option></select></label>
      <Button type="button" variant="outline" className="self-end" disabled={saving} onClick={() => setQuery(initialQuery)}>پاک‌کردن فیلترها</Button>
    </div>
    <div className="flex flex-wrap gap-2"><Button type="button" disabled={saving || !Object.keys(fields).length} onClick={() => edit(null)}>افزودن مورد جدید</Button><Button type="button" variant="outline" disabled={saving || loading} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی فهرست</Button></div>
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {stale && <div className="space-y-2 text-sm"><p>بازخوانی، تغییرات ذخیره‌نشدهٔ فرم را با نسخهٔ تازه جایگزین می‌کند.</p><Button type="button" variant="outline" disabled={refreshing} onClick={() => void refreshEditor()}>دریافت نسخهٔ تازه</Button></div>}
    {(creating || selected) && <form key={`${selected?.id || 'new'}:${editorRevision}`} aria-label="فرم کاتالوگ" onSubmit={save} className="space-y-4 rounded-xl border bg-white p-4">
      <h3 className="font-bold">{selected ? 'ویرایش رکورد' : 'ثبت رکورد جدید'}</h3>
      <fieldset disabled={saving || stale || refreshing} className="grid min-w-0 gap-4 sm:grid-cols-2">
        {relation && (selected ? <p className="text-sm sm:col-span-2">{kind === 'models' ? 'برند والد' : 'مدل والد'}: {parent?.label || parent?.id}</p> : <CatalogParentLookup kind={kind === 'models' ? 'brands' : 'models'} value={parent} onChange={setParent} />)}
        {Object.entries(fields).filter(([key, field]) => !field.read_only && key !== 'id' && key !== relation).map(([key, field]) => <label key={key} className="grid min-w-0 content-start gap-2 text-sm">
          <span>{labels[key] || key}{field.required ? ' *' : ''}</span>
          {field.type === 'boolean' ? <input type="checkbox" name={key} defaultChecked={Boolean(selected?.[key] ?? true)} />
            : field.choices ? <select name={key} className="h-10 min-w-0 rounded-lg border bg-background px-2" defaultValue={String(selected?.[key] ?? '')}>{!field.required && <option value="">انتخاب نشده</option>}{field.choices.map(choice => <option key={choice.value} value={choice.value}>{choices[String(choice.value)] || choice.display_name}</option>)}</select>
            : field.type === 'image upload' ? <><Input type="file" name={key} accept="image/jpeg,image/png,image/webp,image/gif" /><p className="text-xs text-muted-foreground">حداکثر {key === 'logo' ? '۵' : '۱۰'} مگابایت؛ بدون فایل جدید، تصویر فعلی حفظ می‌شود.</p>{selected?.[key + '_url'] && <OptimizedImage src={resolveMediaUrl(String(selected[key + '_url']))} alt={labels[key] || key} className="h-20 max-w-full rounded-lg object-contain" />}</>
            : <Input name={key} type={field.type === 'integer' ? 'number' : 'text'} readOnly={key === 'slug' && Boolean(selected)} dir={key === 'slug' ? 'ltr' : undefined} pattern={key === 'slug' && !selected ? '[A-Za-z0-9_-]+' : undefined} defaultValue={String(selected?.[key] ?? (key === 'sort_order' ? 0 : ''))} required={field.required || key === 'sort_order'} min={field.min_value} max={field.max_value} maxLength={field.max_length} />}
          {field.help_text && <span className="text-xs text-muted-foreground">{field.help_text}</span>}
        </label>)}
      </fieldset>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving || stale || refreshing}>{saving ? 'در حال ذخیره…' : 'ذخیره کاتالوگ'}</Button><Button type="button" variant="outline" disabled={saving} onClick={close}>بستن فرم</Button></div>
    </form>}
    {loadError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700"><span>{loadError}</span><Button type="button" size="sm" variant="outline" onClick={() => setRevision(value => value + 1)}>تلاش دوباره برای فهرست</Button></div>}
    {loading ? <p role="status">در حال دریافت کاتالوگ…</p> : !loadError && data && <div className="divide-y rounded-xl border">{data.results.map(row => <article key={row.id} data-catalog-id={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0"><h3 className="break-words font-semibold">{catalogTitle(row)}</h3><p className="text-xs text-muted-foreground">{row.brand_name}{row.model_name ? ` · ${row.model_name}` : ''} · {row.is_active ? 'فعال' : 'غیرفعال'} · ترتیب {Number(row.sort_order).toLocaleString('fa-IR')}</p>{row.slug && <p className="break-all text-xs text-muted-foreground" dir="ltr">{row.slug}</p>}</div>
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => edit(row)}>ویرایش</Button>{(kind === 'brands' || kind === 'models') && <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => onNavigate({ kind: kind === 'brands' ? 'models' : 'trims', parent: { id: row.id, label: catalogTitle(row) } })}>{kind === 'brands' ? 'مدل‌های این برند' : 'تیپ‌های این مدل'}</Button>}</div>
    </article>)}{!data.results.length && <p className="p-5 text-sm text-muted-foreground">موردی با این فیلترها پیدا نشد.</p>}</div>}
    <nav aria-label="صفحه‌بندی کاتالوگ" className="flex flex-wrap items-center justify-center gap-3"><Button type="button" variant="outline" disabled={saving || loading || query.page <= 1} onClick={() => setQuery(value => ({ ...value, page: value.page - 1 }))}>قبلی</Button><span className="text-sm">صفحه {query.page.toLocaleString('fa-IR')}{data ? ` · ${data.count.toLocaleString('fa-IR')} مورد` : ''}</span><Button type="button" variant="outline" disabled={saving || loading || !data?.next} onClick={() => setQuery(value => ({ ...value, page: value.page + 1 }))}>بعدی</Button></nav>
  </div>;
}
