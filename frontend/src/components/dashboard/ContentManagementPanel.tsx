'use client';

import { useEffect, useRef, useState } from 'react';
import { operations, invalidatePublicConfiguration, type PublicConfiguration } from '@/lib/operations-api';
import { getAuthSessionVersion, resolveMediaUrl } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { prepareContentForm, validateContentUploads, type ContentField } from '@/lib/content-editor-form';

type Row = Record<string, string | number | boolean | null>;
const labels: Record<string, string> = {
  business: 'شماره کسب‌وکار', reference: 'شماره مدرک', issuer: 'مرجع صادرکننده مدرک',
  expires_on: 'تاریخ انقضا', status: 'وضعیت بررسی داخلی', note: 'یادداشت بررسی',
  title: 'عنوان', slug: 'نامک انگلیسی', summary: 'خلاصه', content: 'متن',
  category: 'دسته‌بندی', author: 'نویسنده', read_time: 'زمان مطالعه',
  cover_image: 'تصویر مقاله', meta_title: 'عنوان سئو', meta_description: 'توضیح سئو',
  is_published: 'منتشر شود', sort_order: 'ترتیب نمایش', description: 'توضیحات',
  duration: 'مدت ویدیو', thumbnail: 'تصویر ویدیو', video: 'فایل ویدیو',
  question: 'سؤال', answer: 'پاسخ', image: 'تصویر بنر', target_path: 'مسیر داخلی مقصد',
};
const resourceOptions = [['articles', 'مقاله‌ها'], ['videos', 'ویدیوها'], ['faqs', 'پرسش‌های متداول'], ['banners', 'بنرهای صفحه اصلی']];

export function ContentManagementPanel({ resource }: { resource?: string } = {}) {
  const [kind, setKind] = useState(resource || 'articles');
  const user = useAuth((state) => state.currentUser);
  const isPermit = resource === 'permits';
  if (!user || !(user.role === 'admin' || (isPermit && ['org', 'free_zone_supervisor'].includes(user.role)))) return <p role="alert">دسترسی به مدیریت این محتوا مجاز نیست.</p>;
  const activeKind = resource || kind;
  return <section className="space-y-5">
    {!resource && <div className="flex flex-wrap gap-2">{resourceOptions.map(([key, label]) =>
      <Button key={key} aria-pressed={activeKind === key} variant={activeKind === key ? 'default' : 'outline'} onClick={() => setKind(key)}>{label}</Button>
    )}</div>}
    <ContentEditor key={`${user.id}:${user.role}:${activeKind}`} kind={activeKind} isPermit={isPermit} />
  </section>;
}

function ContentEditor({ kind, isPermit }: { kind: string; isPermit: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [fields, setFields] = useState<Record<string, ContentField>>({});
  const [selected, setSelected] = useState<Row | null>(null);
  const [page, setPage] = useState(1);
  const [next, setNext] = useState(false);
  const [count, setCount] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const session = useRef(getAuthSessionVersion()).current;
  const schemaRef = useRef<Record<string, ContentField> | null>(null);
  const saveLock = useRef(false);
  useEffect(() => {
    let active = true;
    setLoading(true); setRows([]); setNext(false); setLoadError('');
    Promise.all([
      operations<{ results: Row[]; next: string | null; count: number }>(kind + '/?page=' + page),
      schemaRef.current ? Promise.resolve({ actions: { POST: schemaRef.current } }) : operations<{ actions?: { POST?: Record<string, ContentField> } }>(kind + '/', { method: 'OPTIONS' }),
    ]).then(([data, schema]) => {
      if (!active || session !== getAuthSessionVersion()) return;
      if (!schema.actions?.POST) throw new Error('فرم ثبت این بخش در دسترس نیست.');
      setRows(data.results); setCount(data.count);
      setNext(Boolean(data.next));
      schemaRef.current = schema.actions.POST;
      setFields(schema.actions.POST);
    }).catch((failure: unknown) => {
      if (active && session === getAuthSessionVersion()) setLoadError(failure instanceof Error ? failure.message : 'دریافت محتوا انجام نشد.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, page, revision, session]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current || loading || session !== getAuthSessionVersion()) return;
    const form = new FormData(event.currentTarget);
    const uploadError = validateContentUploads(form, fields);
    if (uploadError) { setError(uploadError); return; }
    const body = prepareContentForm(form, fields, Boolean(selected?.id));
    saveLock.current = true;
    setSaving(true); setMessage(''); setError('');
    try {
      await operations(kind + '/' + (selected?.id ? selected.id + '/' : ''), {
        method: selected?.id ? 'PATCH' : 'POST', body,
      });
      if (session !== getAuthSessionVersion()) return;
      if (kind === 'banners') invalidatePublicConfiguration();
      setMessage('تغییرات ذخیره شد.');
      if (!selected?.id) setPage(1);
      setSelected(null);
      setRevision((value) => value + 1);
    } catch (failure) {
      if (session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'ذخیره انجام نشد.');
    } finally { saveLock.current = false; if (session === getAuthSessionVersion()) setSaving(false); }
  }
  const busy = loading || saving;
  return <div className="space-y-5">
    {loadError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{loadError}<Button variant="outline" size="sm" className="mr-2" disabled={busy} onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button></div>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    <div className="flex gap-2">
      <Button disabled={busy || !Object.keys(fields).length} onClick={() => { setSelected({}); setMessage(''); setError(''); }}>ایجاد مورد جدید</Button>
      <Button variant="outline" disabled={busy} onClick={() => setRevision((value) => value + 1)}>بارگیری دوباره</Button>
    </div>
    {selected && <form aria-label="فرم مدیریت محتوا" key={kind + '-' + (selected.id || 'new')} onSubmit={save} className="rounded-xl border bg-card p-5">
      <h3 className="mb-4 font-semibold">{selected.id ? 'ویرایش محتوا' : 'ایجاد محتوای جدید'}</h3>
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        {Object.entries(fields).filter(([key, field]) => !field.read_only && key !== 'id').map(([key, field]) => {
          const long = ['content', 'summary', 'description', 'answer', 'meta_description', 'note'].includes(key);
          const storedFile = ['image upload', 'file upload'].includes(field.type) && typeof selected[key] === 'string'
            ? resolveMediaUrl(String(selected[key])) : '';
          return <label key={key} className={'space-y-2 text-sm ' + (long ? 'sm:col-span-2' : '')}>
            <span className="block">{labels[key] || key}{field.required ? ' *' : ''}</span>
            {field.type === 'boolean' ? <input name={key} type="checkbox" defaultChecked={Boolean(selected[key])} />
              : field.choices ? <select name={key} defaultValue={String(selected[key] ?? field.choices[0]?.value ?? '')} className="w-full rounded-md border p-2">
                {field.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.display_name}</option>)}
              </select>
              : ['image upload', 'file upload'].includes(field.type) ? <>
                <Input name={key} type="file" accept={key === 'video' ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp,image/gif'} required={field.required && !selected.id} />
                <span className="block text-xs text-muted-foreground">{key === 'video' ? 'MP4 یا WebM، حداکثر ۱۵۰ مگابایت' : 'تصویر، حداکثر ۱۰ مگابایت'}</span>
                {storedFile && <span className="block text-xs text-muted-foreground">با انتخاب‌نکردن فایل جدید، فایل فعلی حفظ می‌شود. {/^https?:\/\//.test(storedFile) && <a href={storedFile} target="_blank" rel="noopener noreferrer" className="underline">مشاهده فایل فعلی</a>}</span>}
              </>
              : long ? <textarea className="min-h-28 w-full rounded-md border p-2" name={key} defaultValue={String(selected[key] ?? '')} maxLength={field.max_length} required={field.required} />
              : <Input name={key} type={field.type === 'integer' ? 'number' : field.type === 'date' ? 'date' : 'text'} dir={['slug', 'target_path', 'expires_on'].includes(key) ? 'ltr' : undefined} min={field.min_value ?? (field.type === 'integer' ? (key === 'business' ? 1 : 0) : undefined)} max={field.max_value}
                defaultValue={String(selected[key] ?? (key === 'sort_order' ? '0' : ''))} required={field.required} maxLength={field.max_length} />}
            {field.help_text && <span className="block text-xs text-muted-foreground">{field.help_text}</span>}
          </label>;
        })}
        <div className="flex gap-2 sm:col-span-2"><Button disabled={busy} type="submit">{saving ? 'در حال ذخیره…' : 'ذخیره'}</Button><Button type="button" variant="outline" onClick={() => setSelected(null)}>بستن</Button></div>
      </fieldset>
    </form>}
    <div className="divide-y rounded-xl border" aria-busy={loading}>
      {loading ? <p role="status" className="p-4">در حال دریافت…</p> : rows.map((row) => <div key={String(row.id)} className="flex justify-between gap-3 p-4">
        <div className="min-w-0"><p className="break-words">{row.title || row.question || String(row.business_name || '') + ' · ' + String(row.reference || '')}</p><small>{isPermit ? ({ reviewing: 'در حال بررسی', recorded: 'ثبت بررسی', rejected: 'ردشده' }[String(row.status)] || row.status) : row.is_published ? 'منتشرشده' : 'پیش‌نویس'}</small></div>
        <Button variant="outline" disabled={busy} onClick={() => { setSelected(row); setMessage(''); setError(''); }}>ویرایش</Button>
      </div>)}
      {!loading && !loadError && !rows.length && <p className="p-4">موردی ثبت نشده است.</p>}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm text-muted-foreground">صفحه {page.toLocaleString('fa-IR')}{!loading && !loadError && ` · ${count.toLocaleString('fa-IR')} مورد`}</span>
      <Button variant="outline" disabled={page === 1 || busy} onClick={() => { setSelected(null); setPage((value) => value - 1); }}>قبلی</Button>
      <Button variant="outline" disabled={!next || busy} onClick={() => { setSelected(null); setPage((value) => value + 1); }}>بعدی</Button>
    </div>
  </div>;
}

export function SystemSettingsPanel() {
  const user = useAuth((state) => state.currentUser);
  if (!user || user.role !== 'admin') return <p role="alert">دسترسی به تنظیمات عمومی مجاز نیست.</p>;
  return <SystemSettingsContent key={`${user.id}:${user.role}`} />;
}

function SystemSettingsContent() {
  const [data, setData] = useState<PublicConfiguration['settings'] | null>(null);
  const [saved, setSaved] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const saveLock = useRef(false);
  const session = useRef(getAuthSessionVersion()).current;
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    operations<PublicConfiguration['settings']>('settings/').then((settings) => {
      if (!active || session !== getAuthSessionVersion()) return;
      setData(settings); setSaved(JSON.stringify(settings));
    }).catch((failure) => {
      if (active && session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'دریافت تنظیمات انجام نشد.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, session]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!data || saveLock.current || loading || session !== getAuthSessionVersion()) return;
    saveLock.current = true; setSaving(true); setError(''); setMessage('');
    try {
      const result = await operations<PublicConfiguration['settings']>('settings/', { method: 'PATCH', body: JSON.stringify(data) });
      if (session !== getAuthSessionVersion()) return;
      setData(result); setSaved(JSON.stringify(result));
      invalidatePublicConfiguration(); setMessage('تنظیمات ذخیره شد.');
    } catch (failure) {
      if (session === getAuthSessionVersion()) setError(failure instanceof Error ? failure.message : 'ذخیره تنظیمات انجام نشد.');
    } finally { saveLock.current = false; if (session === getAuthSessionVersion()) setSaving(false); }
  }
  const busy = loading || saving;
  return <div className="space-y-4" aria-busy={busy}>
    {loading && <p role="status">در حال دریافت تنظیمات…</p>}
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}{!data && <Button size="sm" variant="outline" className="mr-2" disabled={busy} onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button>}</div>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    {data && <form aria-label="تنظیمات عمومی سایت" onSubmit={save}>
      <fieldset disabled={busy} className="space-y-4">
        {(['site_name', 'support_phone', 'support_email', 'announcement'] as const).map((key, index) => <label className="block space-y-2" key={key}><span>{['نام سایت', 'تلفن پشتیبانی', 'ایمیل پشتیبانی', 'اطلاعیه عمومی'][index]}</span><Input type={key === 'support_email' ? 'email' : key === 'support_phone' ? 'tel' : 'text'} dir={key === 'support_phone' || key === 'support_email' ? 'ltr' : undefined} value={data[key]} required={key === 'site_name'} maxLength={({ site_name: 100, support_phone: 25, support_email: 254, announcement: 300 })[key]} onChange={(event) => { setData({ ...data, [key]: event.target.value }); setMessage(''); }} /></label>)}
        <label className="flex gap-2"><input type="checkbox" checked={data.newsletter_enabled} onChange={(event) => { setData({ ...data, newsletter_enabled: event.target.checked }); setMessage(''); }} />پذیرش عضویت خبرنامه</label>
        <div className="rounded-xl border p-4 space-y-4">
          <h3 className="font-semibold">امتیاز دعوت دوستان</h3>
          <p className="text-xs leading-6 text-muted-foreground">فقط برای ثبت‌نام‌های جدید پس از تأیید موبایل اعمال می‌شود؛ امتیازهای قبلی تغییر نمی‌کنند. صفر یعنی برای آن طرف امتیازی ثبت نمی‌شود. مصرف امتیاز هنوز فعال نیست.</p>
          {(['referral_inviter_points', 'referral_invitee_points'] as const).map((key, index) => <label className="block space-y-2" key={key}><span>{index === 0 ? 'امتیاز دعوت‌کننده' : 'امتیاز کاربر جدید'}</span><Input type="number" min={0} max={1000} step={1} required value={data[key]} onChange={(event) => { setData({ ...data, [key]: Number(event.target.value) }); setMessage(''); }} /></label>)}
        </div>
        <Button disabled={busy || JSON.stringify(data) === saved} type="submit">{saving ? 'در حال ذخیره…' : 'ذخیره تنظیمات'}</Button>
      </fieldset>
    </form>}
  </div>;
}
