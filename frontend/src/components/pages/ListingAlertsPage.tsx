'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { BellRing, Plus, Pencil, Pause, Play, Trash2, Loader2, Search } from 'lucide-react';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import { operations, type Page } from '@/lib/operations-api';
import { getAuthSessionVersion, ApiError } from '@/lib/api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { fetchAllCatalogBrands, type CatalogBrand } from '@/lib/catalog-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from '@/components/ui/alert-dialog';

type Alert = { id: number; name: string; enabled: boolean; brand_name: string; model_name: string; city: string; plate_type: string; min_price: string | null; max_price: string | null; min_year: number | null; max_mileage: number | null };
type Form = { name: string; brand_name: string; model_name: string; city: string; plate_type: string; min_price: string; max_price: string; min_year: string; max_mileage: string };
const blank: Form = { name: '', brand_name: '', model_name: '', city: '', plate_type: '', min_price: '', max_price: '', min_year: '', max_mileage: '' };
const plateNames: Record<string, string> = { national: 'ملی', free_zone: 'منطقه آزاد', temporary_import: 'گذر موقت' };
const money = (value: string) => BigInt(value).toLocaleString('fa-IR') + ' تومان';
const summaries = (item: Alert) => [item.brand_name, item.model_name && `مدل ${item.model_name}`, item.min_price !== null && `از ${money(item.min_price)}`, item.max_price !== null && `تا ${money(item.max_price)}`, item.city, plateNames[item.plate_type], item.min_year !== null && `از سال ${item.min_year.toLocaleString('fa-IR', { useGrouping: false })}`, item.max_mileage !== null && `تا ${item.max_mileage.toLocaleString('fa-IR')} کیلومتر`].filter(Boolean) as string[];

export function ListingAlertsPage() {
  return <div dir="rtl" className="min-h-[70vh] bg-[#f7f5f0] px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><ListingAlertsPanel /></div></div>;
}

export function ListingAlertsPanel() {
  const user = useAuth(s => s.currentUser);
  const hydrated = useAuth(s => s._hasHydrated);
  const navigate = useNavigation(s => s.navigateTo);
  if (!hydrated) return <p role="status">در حال بررسی حساب…</p>;
  if (!user) return <div className="rounded-2xl border bg-white p-8 text-center"><h1 className="text-xl font-bold text-[#183B56]">هشدار خودرو</h1><p className="my-4 text-sm">برای ذخیره شرایط دلخواه و دریافت اعلان آگهی‌های جدید وارد حساب شوید.</p><Button onClick={() => navigate('login', { returnTo: 'listing-alerts' })}>ورود و ساخت هشدار</Button></div>;
  return <AlertsContent key={user.id} />;
}

function AlertsContent() {
  const [items, setItems] = useState<Alert[]>([]), [page, setPage] = useState(1), [count, setCount] = useState(0);
  const [next, setNext] = useState(false), [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
  const [error, setError] = useState(''), [formError, setFormError] = useState(''), [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<Alert | 'new' | null>(null), [deleting, setDeleting] = useState<Alert | null>(null);
  const [form, setForm] = useState<Form>(blank), [busy, setBusy] = useState(false), [brands, setBrands] = useState<CatalogBrand[]>([]);
  const [brandsError, setBrandsError] = useState(false);
  const lock = useRef(false), request = useRef<{ body: string; key: string } | null>(null);
  const session = useRef(getAuthSessionVersion()).current;
  const alive = useRef(true);
  const valid = () => alive.current && getAuthSessionVersion() === session;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (useInputsChanged([page, revision])) {
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    operations<Page<Alert>>(`listing-alerts/?page=${page}`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setItems(data.results); setNext(Boolean(data.next)); setCount(data.count); }
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof ApiError && reason.status === 404 && page > 1) setPage(p => p - 1);
      else setError(reason instanceof Error ? reason.message : 'دریافت هشدارها انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);
  if (useInputsChanged([editing])) {
      if (!(!editing)) {
          setBrandsError(false);
      }
  }
  useEffect(() => {
    if (!editing) return;
    const controller = new AbortController();
    fetchAllCatalogBrands('', controller.signal).then(data => { if (!controller.signal.aborted) setBrands(data); })
      .catch(() => { if (!controller.signal.aborted) setBrandsError(true); });
    return () => controller.abort();
  }, [editing]);
  function open(item: Alert | 'new') {
    setForm(item === 'new' ? blank : Object.fromEntries(Object.keys(blank).map(key => [key, String(item[key as keyof Alert] ?? '')])) as Form);
    setFormError(''); request.current = null; setEditing(item);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (lock.current || !editing) return;
    const payload = { ...form, min_price: form.min_price || null, max_price: form.max_price || null, min_year: form.min_year ? Number(form.min_year) : null, max_mileage: form.max_mileage ? Number(form.max_mileage) : null };
    if (!form.brand_name && !form.model_name.trim() && !form.city.trim() && !form.plate_type && !form.min_price && !form.max_price && !form.min_year && !form.max_mileage) { setFormError('حداقل یک شرط برای هشدار انتخاب کنید.'); return; }
    if (form.min_price && form.max_price && BigInt(form.min_price) > BigInt(form.max_price)) { setFormError('سقف قیمت باید برابر یا بیشتر از کف قیمت باشد.'); return; }
    lock.current = true; setBusy(true); setFormError('');
    try {
      const body = JSON.stringify(payload);
      if (request.current?.body !== body) request.current = { body, key: crypto.randomUUID() };
      await operations(`listing-alerts/${editing === 'new' ? '' : `${editing.id}/`}`, { method: editing === 'new' ? 'POST' : 'PATCH', body: JSON.stringify({ ...payload, ...(editing === 'new' ? { client_request_id: request.current.key } : {}) }) });
      if (!valid()) return;
      setEditing(null); setPage(1); setRevision(n => n + 1); setNotice('هشدار ذخیره شد؛ آگهی‌های جدید مطابق شرایط، در اعلان‌های شما نمایش داده می‌شوند.'); request.current = null;
    } catch (reason) { if (valid()) setFormError(reason instanceof Error ? reason.message : 'ذخیره انجام نشد.'); }
    finally { lock.current = false; if (valid()) setBusy(false); }
  }
  async function mutate(item: Alert, remove = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      await operations(`listing-alerts/${item.id}/`, { method: remove ? 'DELETE' : 'PATCH', ...(!remove ? { body: JSON.stringify({ enabled: !item.enabled }) } : {}) });
      if (!valid()) return;
      setDeleting(null); setRevision(n => n + 1); setNotice(remove ? 'هشدار حذف شد.' : item.enabled ? 'هشدار متوقف شد.' : 'هشدار فعال شد.');
    } catch (reason) { if (valid()) setError(reason instanceof Error ? reason.message : 'تغییر انجام نشد.'); }
    finally { lock.current = false; if (valid()) setBusy(false); }
  }
  const setText = (key: keyof Form, value: string) => setForm(current => ({ ...current, [key]: value }));
  const numeric = (key: keyof Form, value: string) => { const normalized = normalizeAuthDigits(value).replace(/[,٬\s]/g, ''); if (/^\d{0,19}$/.test(normalized)) setText(key, normalized); };
  return <section dir="rtl" className="min-w-0 space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e6e0d8] bg-white p-5 sm:p-6"><div className="flex min-w-0 gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#183B56]/[0.07] text-[#183B56]"><BellRing className="size-5" /></span><div><h1 className="text-xl font-bold text-[#183B56]">هشدار خودرو</h1><p className="mt-2 text-sm leading-7 text-muted-foreground">خودروی دلخواهت را مشخص کن؛ با انتشار آگهی مطابق شرایطت، داخل سایت اعلان می‌گیری.</p></div></div><Button disabled={busy || count >= 20} onClick={() => open('new')} className="rounded-xl bg-[#183B56]"><Plus className="size-4" />هشدار جدید</Button></header>
    <div className="rounded-xl border border-[#e6e0d8] bg-[#f4efe6] p-4 text-xs leading-7 text-[#74624b]">مثلاً «تویوتا تا ۴ میلیارد تومان در تهران». همهٔ شرط‌های هر هشدار باید هم‌زمان برقرار باشند. اعلان فقط برای انتشار جدید است؛ آگهی‌های قبلی و خودروهای بدون قیمت، با هشدار بودجه تطبیق داده نمی‌شوند.</div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm leading-7 text-emerald-800">{notice}</p>}
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}<Button variant="outline" size="sm" className="ms-2" onClick={() => setRevision(n => n + 1)}>تلاش دوباره</Button></div>}
    {loading && <p role="status" className="flex items-center gap-2 p-4 text-sm"><Loader2 className="size-4 motion-safe:animate-spin" />در حال دریافت هشدارها…</p>}
    {!loading && !error && !items.length && <div className="rounded-2xl border border-dashed border-[#dcd5ca] bg-white p-10 text-center"><Search className="mx-auto mb-4 size-10 text-[#b3986c]" /><h2 className="font-bold text-[#183B56]">هنوز هشداری نساخته‌ای</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">قیمت، برند یا شرایط موردنظرت را ذخیره کن تا آگهی‌های جدید را از دست ندهی.</p></div>}
    <div className="grid min-w-0 gap-4 md:grid-cols-2">{items.map(item => <article data-alert-id={item.id} key={item.id} className="min-w-0 space-y-4 rounded-2xl border border-[#e6e0d8] bg-white p-5"><div className="flex items-start justify-between gap-3"><h2 className="break-words font-bold leading-7 text-[#183B56]">{item.name}</h2><Badge variant="outline" className={`shrink-0 rounded-full ${item.enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'text-muted-foreground'}`}>{item.enabled ? 'فعال' : 'متوقف'}</Badge></div><div className="flex flex-wrap gap-2">{summaries(item).map((text, i) => <span key={i} className="max-w-full break-words rounded-lg bg-[#f7f5f0] px-2.5 py-1.5 text-xs leading-6">{text}</span>)}</div><div className="flex flex-wrap gap-2 border-t border-[#eee9e2] pt-3"><Button variant="ghost" size="sm" disabled={busy || loading} onClick={() => open(item)}><Pencil className="size-3.5" />ویرایش</Button><Button variant="ghost" size="sm" disabled={busy || loading} onClick={() => void mutate(item)}>{item.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}{item.enabled ? 'توقف' : 'فعال‌کردن'}</Button><Button variant="ghost" size="sm" disabled={busy || loading} className="text-red-700" onClick={() => setDeleting(item)}><Trash2 className="size-3.5" />حذف</Button></div></article>)}</div>
    <nav aria-label="صفحه‌بندی هشدارهای خودرو" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3"><Button size="sm" variant="outline" disabled={page === 1 || loading || busy} onClick={() => { setItems([]); setPage(p => p - 1); }}>قبلی</Button><span className="text-xs text-muted-foreground">صفحه {page.toLocaleString('fa-IR')} · {count.toLocaleString('fa-IR')} از ۲۰ هشدار</span><Button size="sm" variant="outline" disabled={!next || loading || busy} onClick={() => { setItems([]); setPage(p => p + 1); }}>بعدی</Button></nav>
    <Dialog open={editing !== null} onOpenChange={open => { if (!open && !busy) setEditing(null); }}><DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-xl"><DialogHeader><DialogTitle>{editing === 'new' ? 'هشدار جدید خودرو' : 'ویرایش هشدار خودرو'}</DialogTitle><DialogDescription>قیمت‌ها به تومان هستند. شرط‌های خالی، محدودیتی ایجاد نمی‌کنند.</DialogDescription></DialogHeader><form onSubmit={save} className="space-y-4"><fieldset disabled={busy} className="space-y-4">
      <div className="space-y-2"><Label htmlFor="alert-name">نام هشدار</Label><Input id="alert-name" required maxLength={100} placeholder="مثلاً خودروی تا ۴ میلیارد" value={form.name} onChange={e => setText('name', e.target.value)} /></div>
      <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="alert-min-price">کف قیمت (تومان)</Label><Input id="alert-min-price" dir="ltr" inputMode="numeric" value={form.min_price} onChange={e => numeric('min_price', e.target.value)} /></div><div className="space-y-2"><Label htmlFor="alert-max-price">سقف قیمت (تومان)</Label><Input id="alert-max-price" dir="ltr" inputMode="numeric" placeholder="4000000000" value={form.max_price} onChange={e => numeric('max_price', e.target.value)} />{form.max_price && <p className="text-xs text-muted-foreground">{money(form.max_price)}</p>}</div><div className="space-y-2"><Label htmlFor="alert-brand">برند خودرو</Label><Input id="alert-brand" list="alert-brands" maxLength={100} placeholder="همه برندها" value={form.brand_name} onChange={e => setText('brand_name', e.target.value)} /><datalist id="alert-brands">{brands.map(brand => <option key={brand.id} value={brand.name}>{brand.name_fa || brand.name}</option>)}</datalist>{brandsError && <p className="text-xs text-muted-foreground">فهرست برندها دریافت نشد؛ نام برند را مانند آگهی وارد کنید.</p>}</div><div className="space-y-2"><Label htmlFor="alert-model">مدل (بخشی از نام)</Label><Input id="alert-model" maxLength={120} placeholder="مثلاً Camry یا کمری" value={form.model_name} onChange={e => setText('model_name', e.target.value)} /></div></div>
      <details className="rounded-xl border p-3" open={Boolean(form.city || form.plate_type || form.min_year || form.max_mileage) || undefined}><summary className="cursor-pointer text-sm font-medium text-[#183B56]">شرایط بیشتر: شهر، پلاک، سال و کارکرد</summary><div className="mt-4 grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="alert-city">شهر</Label><Input id="alert-city" maxLength={100} placeholder="همه شهرها" value={form.city} onChange={e => setText('city', e.target.value)} /></div><div className="space-y-2"><Label htmlFor="alert-plate">نوع پلاک</Label><select id="alert-plate" className="h-10 w-full rounded-md border bg-white px-2 text-sm" value={form.plate_type} onChange={e => setText('plate_type', e.target.value)}><option value="">همه پلاک‌ها</option>{Object.entries(plateNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div><div className="space-y-2"><Label htmlFor="alert-year">حداقل سال ساخت (میلادی)</Label><Input id="alert-year" inputMode="numeric" dir="ltr" placeholder="2020" value={form.min_year} onChange={e => numeric('min_year', e.target.value)} /></div><div className="space-y-2"><Label htmlFor="alert-mileage">حداکثر کارکرد (کیلومتر)</Label><Input id="alert-mileage" inputMode="numeric" dir="ltr" value={form.max_mileage} onChange={e => numeric('max_mileage', e.target.value)} /></div></div></details>
      {formError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm leading-7 text-red-700">{formError}</p>}
      <div className="flex gap-2"><Button type="submit" disabled={busy} className="bg-[#183B56]">{busy ? 'در حال ذخیره…' : 'ذخیره هشدار'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>انصراف</Button></div>
    </fieldset></form></DialogContent></Dialog>
    <AlertDialog open={deleting !== null} onOpenChange={open => { if (!open && !busy) setDeleting(null); }}><AlertDialogContent dir="rtl"><AlertDialogHeader><AlertDialogTitle>حذف هشدار خودرو</AlertDialogTitle><AlertDialogDescription>هشدار «{deleting?.name}» حذف شود؟ اعلان‌های قبلی در حساب شما باقی می‌مانند.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>انصراف</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={event => { event.preventDefault(); if (deleting) void mutate(deleting, true); }}>حذف هشدار</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}
