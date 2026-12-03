'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Car, Download, FileText, History, PlusCircle, Settings2, Trash2, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { VehicleCreationAttempts } from '@/lib/smart-vehicle-submission';
import { vehicleApi, downloadPrivateDocument, type PrivateVehicle, type VehicleInput, type PrivatePage, type VehicleService, type VehicleDocument, type VehicleHistory } from '@/lib/smart-vehicle-api';
import { OwnerOperatorAccess } from '@/components/smart-vehicle/OperatorAccess';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { toPersianNumber } from '@/lib/utils';

const dateFormat = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium' });
const dateLabel = (value: string) => dateFormat.format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value));
const labels: Record<string, string> = { brand: 'برند خودرو', model: 'مدل خودرو', year: 'سال ساخت (شمسی یا میلادی)', mileage: 'کارکرد (کیلومتر)', color: 'رنگ', fuel: 'نوع سوخت', transmission: 'گیربکس', body_type: 'نوع بدنه', notes: 'توضیحات', title: 'عنوان', performed_on: 'تاریخ انجام', cost: 'هزینه (تومان)' };
const blank: VehicleInput = { brand: '', model: '', year: 1405, mileage: 0, color: '', fuel: '', transmission: '', body_type: '', notes: '' };
const panel = 'rounded-2xl border border-[#e6e0d8] bg-white p-4 sm:p-5';
const tabs = [{ id: 'specs', label: 'مشخصات فنی', icon: Settings2 }, { id: 'services', label: 'سوابق و خدمات', icon: Wrench }, { id: 'documents', label: 'مدارک خودرو', icon: FileText }, { id: 'history', label: 'تاریخچه اطلاعات', icon: History }, { id: 'access', label: 'دسترسی اپراتور', icon: Settings2 }];
const emptyService = { title: '', performed_on: '', mileage: '', cost: '', notes: '' };
type Child = VehicleService | VehicleDocument | VehicleHistory;
function Pager({ page, data, loading, onPage }: { page: number; data: PrivatePage<unknown> | null; loading: boolean; onPage: (page: number) => void }) {
  return <nav aria-label="صفحه‌بندی پرونده‌ها" className="flex flex-wrap items-center justify-center gap-3 py-3 text-sm">
    <Button type="button" variant="outline" size="sm" disabled={loading || !data?.previous} onClick={() => onPage(page - 1)}>قبلی</Button>
    <span>صفحه {toPersianNumber(page)}{data ? ` · ${toPersianNumber(data.count)} مورد` : ''}</span>
    <Button type="button" variant="outline" size="sm" disabled={loading || !data?.next} onClick={() => onPage(page + 1)}>بعدی</Button>
  </nav>;
}

export function PrivateGarage({ addIntent = false, trigger = 0 }: { addIntent?: boolean; trigger?: number }) {
  const user = useAuth(s => s.currentUser);
  const hydrated = useAuth(s => s._hasHydrated);
  const navigate = useNavigation(s => s.navigateTo);
  if (!hydrated) return <p role="status">در حال بررسی ورود…</p>;
  if (!user) return <div className={`${panel} space-y-3 text-center`}><h3 className="font-bold">گاراژ دیجیتال شخصی شما</h3><p className="text-sm">برای ثبت خودرو و دسترسی خصوصی به مدارک و سوابق وارد حساب شوید.</p><Button onClick={() => navigate('login', { returnTo: 'smart-id' })}>ورود به حساب</Button></div>;
  return <GarageContents key={user.id} addIntent={addIntent} trigger={trigger} />;
}

function GarageContents({ addIntent, trigger }: { addIntent: boolean; trigger: number }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PrivatePage<PrivateVehicle> | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<PrivateVehicle | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [recordConflict, setRecordConflict] = useState(false);
  const detailRequest = useRef<AbortController | null>(null);
  const [tab, setTab] = useState('specs');
  const [form, setForm] = useState<VehicleInput>(blank);
  const [creating, setCreating] = useState(addIntent);
  const [childPage, setChildPage] = useState(1);
  const [children, setChildren] = useState<PrivatePage<Child> | null>(null);
  const [childLoading, setChildLoading] = useState(false);
  const [childError, setChildError] = useState('');
  const [service, setService] = useState(emptyService);
  const [editingService, setEditingService] = useState<string>();
  const [dateOpen, setDateOpen] = useState(false);
  const [documentTitle, setDocumentTitle] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<{ title: string; run: () => Promise<unknown> } | null>(null);
  const keys = useRef<Record<string, string>>({});
  const vehicleAttempts = useRef(new VehicleCreationAttempts());
  const mutating = useRef(false);
  const alive = useRef(true);
  const cancelDetailLoad = useCallback(() => { detailRequest.current?.abort(); detailRequest.current = null; }, []);
  const beginCreation = useCallback(() => {
    if (mutating.current) return;
    cancelDetailLoad(); vehicleAttempts.current.clear();
    setSelected(null); setForm(blank); setCreating(true); setError(''); setMessage('');
    setDetailLoading(false); setDetailError(''); setRecordConflict(false);
  }, [cancelDetailLoad]);
  const closeVehicle = useCallback(() => {
    if (mutating.current) return;
    cancelDetailLoad(); vehicleAttempts.current.clear();
    setCreating(false); setSelected(null); setError('');
    setDetailLoading(false); setDetailError(''); setRecordConflict(false);
  }, [cancelDetailLoad]);
  useEffect(() => { const creationAttempts = vehicleAttempts.current; alive.current = true; return () => { alive.current = false; cancelDetailLoad(); creationAttempts.clear(); }; }, [cancelDetailLoad]);
  useEffect(() => { if (trigger) beginCreation(); }, [trigger, beginCreation]);
  if (useInputsChanged([page, revision])) {
      setLoading(true);
      setError('');
      setData(null);
  }
  useEffect(() => {
    const controller = new AbortController();

    vehicleApi.list(page, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'دریافت پرونده‌ها انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);
  if (useInputsChanged([selected, tab, childPage, revision])) {
      setChildren(null);
      setChildError('');
      if (!(!selected || (tab === 'specs' || tab === 'access'))) {
          setChildLoading(true);
      }
  }
  useEffect(() => {

    if (!selected || (tab === 'specs' || tab === 'access')) return;
    const controller = new AbortController();

    const pending: Promise<PrivatePage<Child>> = tab === 'services' ? vehicleApi.services(selected.id, childPage, controller.signal) : tab === 'documents' ? vehicleApi.documents(selected.id, childPage, controller.signal) : vehicleApi.history(selected.id, childPage, controller.signal);
    pending.then(result => { if (!controller.signal.aborted) setChildren(result); })
      .catch(e => { if (!controller.signal.aborted) setChildError(e instanceof Error ? e.message : 'دریافت اطلاعات انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setChildLoading(false); });
    return () => controller.abort();
  }, [selected, tab, childPage, revision]);
  function key(name: string) { return keys.current[name] ??= crypto.randomUUID(); }
  async function mutate(run: () => Promise<unknown>, done: () => void, success: string) {
    if (mutating.current || detailRequest.current) return;
    mutating.current = true;
    const session = getAuthSessionVersion();
    setBusy(true); setError(''); setMessage('');
    try {
      await run();
      if (!alive.current || session !== getAuthSessionVersion()) return;
      done(); setMessage(success); setRevision(v => v + 1);
    } catch (e) {
      if (alive.current && session === getAuthSessionVersion()) {
        if (e instanceof ApiError && e.status === 409 && e.payload && typeof e.payload === 'object'
          && 'code' in e.payload && e.payload.code === 'vehicle_version_conflict') setRecordConflict(true);
        setError(e instanceof Error ? e.message : 'ذخیره انجام نشد؛ دوباره تلاش کنید.');
      }
    } finally { mutating.current = false; if (alive.current && session === getAuthSessionVersion()) setBusy(false); }
  }
  function open(vehicle: PrivateVehicle, preserveDraft = false) {
    if (mutating.current) return;
    cancelDetailLoad();
    const controller = new AbortController(); detailRequest.current = controller;
    const session = getAuthSessionVersion();
    const current = () => alive.current && detailRequest.current === controller && !controller.signal.aborted;
    vehicleAttempts.current.clear();
    setSelected(vehicle); if (!preserveDraft) { setForm(blank); setRecordConflict(false); }
    setCreating(false); setTab('specs'); setChildPage(1); setDetailLoading(true); setDetailError('');
    setService(emptyService); setEditingService(undefined); setDocumentTitle(''); setError(''); setMessage('');
    void vehicleApi.get(vehicle.id, controller.signal).then(fresh => {
      if (!current()) return;
      if (session !== getAuthSessionVersion()) throw new Error('نشست شما تغییر کرده است؛ پرونده را دوباره باز کنید.');
      if (fresh.id !== vehicle.id) throw new Error('پاسخ پرونده معتبر نیست. دوباره تلاش کنید.');
      setSelected(fresh); setForm(fresh); setRecordConflict(false);
      setData(previous => previous ? { ...previous, results: previous.results.map(item => item.id === fresh.id ? fresh : item) } : previous);
      if (preserveDraft) setMessage('نسخهٔ تازه دریافت شد؛ تغییرات خود را دوباره بررسی و اعمال کنید.');
    }).catch(reason => {
      if (!current()) return;
      setDetailError(session !== getAuthSessionVersion() ? 'نشست شما تغییر کرده است؛ پرونده را دوباره باز کنید.'
        : reason instanceof ApiError && reason.status === 404 ? 'این پرونده حذف شده یا دسترسی به آن ندارید.'
          : reason instanceof Error ? reason.message : 'دریافت پرونده انجام نشد. دوباره تلاش کنید.');
    }).finally(() => {
      if (detailRequest.current === controller) {
        detailRequest.current = null;
        if (alive.current && !controller.signal.aborted) setDetailLoading(false);
      }
    });
  }
  function saveVehicle(event: FormEvent) {
    event.preventDefault();
    if (detailRequest.current || detailLoading || detailError || (selected && recordConflict)) return;
    const body: VehicleInput = Object.fromEntries(Object.keys(blank).map(name => [name, form[name as keyof VehicleInput]])) as VehicleInput;
    let saved: PrivateVehicle;
    void mutate(async () => { saved = selected ? await vehicleApi.update(selected.id, body, selected.version) : await vehicleApi.create(body, vehicleAttempts.current.keyFor(body)); }, () => {
      vehicleAttempts.current.clear(); setCreating(false); setSelected(saved); setForm(saved); setPage(1);
    }, 'مشخصات خودرو ذخیره شد.');
  }
  function saveService(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    if (!service.performed_on) { setError('تاریخ انجام سرویس را انتخاب کنید.'); return; }
    void mutate(() => vehicleApi.saveService(selected.id, { ...service, mileage: service.mileage === '' ? null : Number(normalizeAuthDigits(service.mileage)), cost: service.cost === '' ? null : Number(normalizeAuthDigits(service.cost)) }, key('service'), editingService), () => {
      delete keys.current.service; setService(emptyService); setEditingService(undefined); setChildPage(1);
    }, 'سابقه خدمات ذخیره شد.');
  }
  function upload(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    const file = fileInput.current?.files?.[0];
    if (!file) { setError('فایل مدرک را انتخاب کنید.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('حجم هر مدرک حداکثر ۵ مگابایت است.'); return; }
    const body = new FormData(); body.append('title', documentTitle); body.append('file', file);
    void mutate(() => vehicleApi.upload(selected.id, body, key('document')), () => {
      delete keys.current.document; setDocumentTitle(''); if (fileInput.current) fileInput.current.value = ''; setChildPage(1);
    }, 'مدرک به‌صورت خصوصی ذخیره شد.');
  }
  const status = <>{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}{message && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}</>;
  return <div dir="rtl" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-xl font-bold text-[#183B56]"><Car className="size-5" />گاراژ دیجیتال من</h2><Button onClick={beginCreation}><PlusCircle className="size-4" />ثبت خودرو</Button></div>
    <p className="text-sm leading-7 text-muted-foreground">پرونده خصوصی برای اطلاعات ثبت‌شده توسط شما؛ این اطلاعات استعلام رسمی یا سوابق تأییدشده نیستند.</p>
    {!selected && !creating && status}
    {loading ? <p role="status">در حال دریافت خودروها…</p> : !data && error ? <Button variant="outline" onClick={() => setRevision(v => v + 1)}>تلاش دوباره</Button> : data?.results.length === 0 ? <div className={`${panel} text-center text-sm text-muted-foreground`}>هنوز خودرویی ثبت نکرده‌اید. با «ثبت خودرو» اولین پرونده را بسازید.</div> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{data?.results.map(v => <button key={v.id} onClick={() => open(v)} className={`${panel} min-w-0 space-y-2 text-start transition-colors hover:border-[#b58a50]`}><Car className="size-7 text-[#b58a50]" /><h3 className="break-words font-bold text-[#183B56]">{v.brand} {v.model}</h3><p className="text-sm">{toPersianNumber(v.year)} · {toPersianNumber(v.mileage.toLocaleString('en-US'))} کیلومتر</p><p className="text-xs text-muted-foreground">آخرین تغییر: {dateLabel(v.updated_at)}</p><span className="block pt-2 text-sm text-[#183B56]">مشاهده و مدیریت پرونده ←</span></button>)}</div>}
    <Pager page={page} data={data} loading={loading} onPage={setPage} />
    <Dialog open={creating || Boolean(selected)} onOpenChange={value => { if (!value) closeVehicle(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl" onInteractOutside={event => { if (mutating.current) event.preventDefault(); }}>
        <DialogHeader className="text-start"><DialogTitle>{selected ? (detailLoading || detailError ? 'پروندهٔ خودرو' : `${selected.brand} ${selected.model}`) : 'ثبت شناسنامه خودرو'}</DialogTitle><DialogDescription>پرونده خصوصی شماست؛ دسترسی اپراتور فقط با مجوز شما در بخش «دسترسی اپراتور» ممکن است. ثبت پرونده، اثبات مالکیت رسمی نیست.</DialogDescription></DialogHeader>
        {status}
        {recordConflict && selected && !detailLoading && !detailError && <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-7"><p>تغییرات ذخیره‌نشدهٔ شما هنوز در فرم هستند. دریافت نسخهٔ تازه، اطلاعات فرم را با نسخهٔ ذخیره‌شده جایگزین می‌کند.</p><Button type="button" variant="outline" disabled={busy} onClick={() => { if (selected) open(selected, true); }}>دریافت نسخهٔ تازه</Button></div>}
        {detailLoading && <p role="status" className="py-6 text-center text-sm text-muted-foreground">در حال دریافت آخرین اطلاعات خودرو…</p>}
        {detailError && <div role="alert" className="space-y-3 rounded-xl bg-red-50 p-3 text-sm text-red-800"><p>{detailError}</p><Button type="button" variant="outline" onClick={() => { if (selected) open(selected, true); }}>تلاش دوباره برای دریافت پرونده</Button></div>}
        {!detailLoading && !detailError && <Tabs dir="rtl" value={creating ? 'specs' : tab} onValueChange={value => { setTab(value); setChildPage(1); setError(''); setMessage(''); }}>
          <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-5">{tabs.map(({ id, label, icon: Icon }) => <TabsTrigger key={id} value={id} disabled={busy || (creating && id !== 'specs')} className="min-h-10 gap-1 whitespace-normal text-xs"><Icon className="size-4 shrink-0" />{label}</TabsTrigger>)}</TabsList>
          <TabsContent value="specs"><form onSubmit={saveVehicle} className="space-y-4 pt-3"><fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">{Object.keys(blank).filter(name => name !== 'notes').map(name => <label key={name} className="grid gap-1.5 text-sm">{labels[name]}{['brand', 'model', 'year', 'mileage'].includes(name) ? ' *' : ''}<Input required={['brand', 'model', 'year', 'mileage'].includes(name)} maxLength={name === 'model' ? 100 : 60} type={['year', 'mileage'].includes(name) ? 'number' : 'text'} min={name === 'year' ? 1300 : 0} max={name === 'year' ? 2200 : name === 'mileage' ? 10000000 : undefined} value={form[name as keyof VehicleInput]} onChange={e => setForm(f => ({ ...f, [name]: ['year', 'mileage'].includes(name) ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value }))} /></label>)}<label className="grid gap-1.5 text-sm sm:col-span-2">توضیحات<Textarea aria-label="توضیحات" maxLength={3000} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></label></fieldset><div className="flex flex-wrap justify-between gap-3"><Button type="submit" disabled={busy || recordConflict}>{busy ? 'در حال ذخیره…' : 'ذخیره مشخصات'}</Button>{selected && <Button type="button" variant="outline" disabled={busy} className="text-red-700" onClick={() => setConfirm({ title: 'حذف کامل خودرو، مدارک، سوابق و تاریخچهٔ آن؟ این کار قابل بازگشت نیست.', run: () => vehicleApi.remove(selected.id) })}><Trash2 className="size-4" />حذف پرونده</Button>}</div></form></TabsContent>
          <TabsContent value="services" className="space-y-4 pt-3"><form onSubmit={saveService} className={`${panel} space-y-3`}><h3 className="font-bold">{editingService ? 'ویرایش سابقه خدمات' : 'افزودن سابقه خدمات'}</h3><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">عنوان سرویس *<Input required maxLength={150} value={service.title} onChange={e => setService(s => ({ ...s, title: e.target.value }))} /></label><div className="grid gap-1 text-sm"><span>تاریخ انجام *</span><Popover open={dateOpen} onOpenChange={setDateOpen}><PopoverTrigger asChild><Button type="button" variant="outline" className="justify-start">{service.performed_on ? dateLabel(service.performed_on) : 'انتخاب تاریخ شمسی'}</Button></PopoverTrigger><PopoverContent className="max-h-[70dvh] w-auto overflow-y-auto p-0" align="start"><Calendar calendarSystem="persian" mode="single" captionLayout="dropdown" startMonth={new Date(1970, 0)} endMonth={new Date()} selected={service.performed_on ? new Date(`${service.performed_on}T12:00:00+03:30`) : undefined} disabled={{ after: new Date() }} timeZone="Asia/Tehran" onSelect={day => { if (day) { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(day); const get = (type: string) => parts.find(p => p.type === type)?.value; setService(s => ({ ...s, performed_on: `${get('year')}-${get('month')}-${get('day')}` })); setDateOpen(false); } }} /></PopoverContent></Popover></div>{(['mileage', 'cost'] as const).map(name => <label className="grid gap-1 text-sm" key={name}>{labels[name]}<Input type="text" inputMode="numeric" pattern="[0-9۰-۹٠-٩]*" value={service[name]} onChange={e => setService(s => ({ ...s, [name]: e.target.value }))} /></label>)}<label className="grid gap-1 text-sm sm:col-span-2">توضیحات<Textarea maxLength={3000} value={service.notes} onChange={e => setService(s => ({ ...s, notes: e.target.value }))} /></label></fieldset><div className="flex gap-2"><Button disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیره سابقه'}</Button>{editingService && <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditingService(undefined); setService(emptyService); }}>لغو ویرایش</Button>}</div></form></TabsContent>
          <TabsContent value="documents" className="space-y-4 pt-3"><form onSubmit={upload} className={`${panel} space-y-3`}><h3 className="font-bold">افزودن مدرک خصوصی</h3><label className="grid gap-1 text-sm">عنوان مدرک *<Input required maxLength={150} value={documentTitle} disabled={busy} onChange={e => setDocumentTitle(e.target.value)} /></label><label className="grid gap-1 text-sm">فایل *<Input ref={fileInput} required type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" disabled={busy} /></label><p className="text-xs leading-6 text-muted-foreground">PDF، JPG، PNG یا WebP · حداکثر ۵ مگابایت؛ ۳۰ مدرک برای هر خودرو و ۱۰۰ مدرک برای هر حساب.</p><Button disabled={busy}>{busy ? 'در حال بارگذاری…' : 'بارگذاری مدرک'}</Button></form></TabsContent>
          {selected && <TabsContent value="access"><OwnerOperatorAccess key={selected.id} vehicle={selected.id} /></TabsContent>}
          {selected && tab !== 'specs' && tab !== 'access' && <div className="space-y-3 pt-3">{childLoading ? <p role="status">در حال دریافت…</p> : childError ? <div role="alert" className="text-sm text-red-700">{childError}<Button variant="outline" size="sm" onClick={() => setRevision(v => v + 1)}>تلاش دوباره</Button></div> : children?.results.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">هنوز موردی ثبت نشده است.</p> : children?.results.map(item => <div key={item.id} className={`${panel} min-w-0 space-y-2 break-words`}><h3 className="font-bold">{item.title}</h3>{tab === 'services' ? <><p className="text-sm">تاریخ انجام: {dateLabel((item as VehicleService).performed_on)}</p>{(item as VehicleService).mileage !== null && <p className="text-sm">کارکرد: {toPersianNumber((item as VehicleService).mileage!)} کیلومتر</p>}{(item as VehicleService).cost !== null && <p className="text-sm">هزینه: {toPersianNumber((item as VehicleService).cost!.toLocaleString('en-US'))} تومان</p>}<p className="whitespace-pre-wrap text-sm leading-7">{(item as VehicleService).notes}</p><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => { const s = item as VehicleService; setEditingService(s.id); setService({ title: s.title, performed_on: s.performed_on, mileage: s.mileage === null ? '' : String(s.mileage), cost: s.cost === null ? '' : String(s.cost), notes: s.notes }); }}>ویرایش</Button><Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm({ title: 'این سابقه خدمات حذف شود؟', run: () => vehicleApi.removeService(selected.id, String(item.id)) })}>حذف</Button></div></> : tab === 'documents' ? <><p className="break-all text-xs text-muted-foreground">{(item as VehicleDocument).original_name} · {toPersianNumber(Math.ceil((item as VehicleDocument).size / 1024))} کیلوبایت</p><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => void mutate(() => downloadPrivateDocument(selected.id, item as VehicleDocument), () => {}, 'فایل دریافت شد.')}><Download className="size-4" />دریافت مدرک</Button><Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm({ title: 'این مدرک و فایل آن حذف شود؟', run: () => vehicleApi.removeDocument(selected.id, String(item.id)) })}>حذف مدرک</Button></div></> : <><p className="text-xs text-muted-foreground">{dateLabel(item.created_at)}</p><div className="space-y-1 text-sm">{Object.entries((item as VehicleHistory).changes).map(([field, value]) => <p key={field} className="whitespace-pre-wrap break-words leading-7"><span className="font-medium">{labels[field] || field}: </span>{value && typeof value === 'object' && 'before' in value ? <>{String((value as { before: unknown }).before ?? '—')} ← {String((value as { before: unknown; after?: unknown }).after ?? '—')}</> : field === 'performed_on' ? dateLabel(String(value)) : String(value)}</p>)}</div></>}</div>)}<Pager page={childPage} data={children} loading={childLoading || busy} onPage={setChildPage} /></div>}
        </Tabs>}
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(confirm)} onOpenChange={open => { if (!open && !busy) setConfirm(null); }}><DialogContent dir="rtl" className="sm:max-w-md"><DialogHeader><DialogTitle>تأیید حذف</DialogTitle><DialogDescription>{confirm?.title}</DialogDescription></DialogHeader>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<div className="flex gap-3"><Button disabled={busy} className="bg-red-700 text-white hover:bg-red-800" onClick={() => { if (confirm) void mutate(confirm.run, () => { if (tab === 'specs') { setSelected(null); setPage(1); } else setChildPage(1); setConfirm(null); }, 'حذف انجام شد.'); }}>{busy ? 'در حال حذف…' : 'حذف'}</Button><Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>انصراف</Button></div></DialogContent></Dialog>
  </div>;
}
