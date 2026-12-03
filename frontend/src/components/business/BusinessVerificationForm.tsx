'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { fetchMyBusiness, updateMyBusiness, type BusinessProfile } from '@/lib/business-api';
import { businessFields, businessToForm, businessFormPayload } from '@/lib/business-profile-form';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { getAuthSessionVersion } from '@/lib/api';
import { useAuth, queueAccountProfileTask } from '@/stores/auth';

// پروانه کسب نمایشگاه و مجوز واردات نمایندگی فیلدهای مستقل دارند.
export function BusinessVerificationForm() {
  const user = useAuth(state => state.currentUser);
  if (!user?.businessAccess?.is_owner) return <p className="text-sm text-muted-foreground">ویرایش اطلاعات کسب‌وکار فقط برای مالک امکان‌پذیر است.</p>;
  return <BusinessProfileEditor key={`${user.id}:${user.businessAccess.id}:${user.businessAccess.kind}`} />;
}
function BusinessProfileEditor() {
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  if (useInputsChanged([attempt])) {
      setLoading(true);
  }
  useEffect(() => {
    let active = true;

    fetchMyBusiness().then(result => {
      if (active) { setProfile(result); setForm(businessToForm(result)); setMessage(null); }
    }).catch(error => { if (active) setMessage({ error: true, text: error instanceof Error ? error.message : 'دریافت اطلاعات انجام نشد.' }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile || lock.current) return;
    lock.current = true; setSaving(true); setMessage(null);
    const version = getAuthSessionVersion();
    try {
      const result = await queueAccountProfileTask(async () => {
        const saved = await updateMyBusiness(businessFormPayload(form, profile.kind, businessToForm(profile)));
        if (version === getAuthSessionVersion()) await useAuth.getState().refreshSession();
        return saved;
      });
      setProfile(result); setForm(businessToForm(result));
      setMessage({ error: false, text: result.verification_status === 'pending' ? 'اطلاعات ذخیره شد و در صف بررسی مدیریت است.' : 'اطلاعات کسب‌وکار ذخیره شد.' });
    } catch (error) { setMessage({ error: true, text: error instanceof Error ? error.message : 'ذخیره اطلاعات انجام نشد.' }); }
    finally { lock.current = false; setSaving(false); }
  };
  if (loading) return <div role="status" className="flex items-center gap-2 py-8"><Loader2 className="size-5 animate-spin" />در حال دریافت اطلاعات کسب‌وکار...</div>;
  if (!profile) return <div role="alert" className="space-y-3"><p className="text-sm text-red-700">{message?.text}</p><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>تلاش دوباره</Button></div>;
  const statuses = { pending: 'در انتظار بررسی مدیریت', verified: 'تأیید شده', rejected: 'رد شده؛ اطلاعات را اصلاح و دوباره ثبت کنید.', suspended: 'تعلیق شده؛ با مدیریت تماس بگیرید.' };
  return <form onSubmit={submit} className="space-y-5">
    <div className="rounded-xl border bg-muted/30 p-4 text-sm" role="status"><p>{statuses[profile.verification_status]}</p>{profile.verification_note && <p className="mt-2">توضیح مدیریت: {profile.verification_note}</p>}<p className="mt-2 text-xs text-muted-foreground">تغییر اطلاعات هویتی کسب‌وکار تأییدشده نیاز به بررسی مجدد مدیریت دارد.</p></div>
    <fieldset disabled={saving} className="grid gap-4 md:grid-cols-2">
      {businessFields(profile.kind).map(field => <div key={field.key} className={`space-y-2 ${['address', 'description'].includes(field.key) ? 'md:col-span-2' : ''}`}>
        <Label htmlFor={`business-${field.key}`}>{field.label}{field.required ? ' *' : ''}</Label>
        {['address', 'description', 'working_hours'].includes(field.key) ? <Textarea id={`business-${field.key}`} value={form[field.key] || ''} required={field.required} onChange={event => { setForm(current => ({ ...current, [field.key]: event.target.value })); setMessage(null); }} /> :
          <Input id={`business-${field.key}`} value={form[field.key] || ''} type={field.type || 'text'} dir={field.type || field.key === 'postal_code' ? 'ltr' : 'rtl'} maxLength={field.max} required={field.required}
            onChange={event => { const value = ['phone', 'postal_code', 'national_id'].includes(field.key) ? normalizeAuthDigits(event.target.value) : event.target.value; setForm(current => ({ ...current, [field.key]: value })); setMessage(null); }} />}
      </div>)}
    </fieldset>
    {message && <p role={message.error ? 'alert' : 'status'} className={`rounded-lg border p-3 text-sm ${message.error ? 'text-red-700' : 'text-emerald-700'}`}>{message.text}</p>}
    <Button type="submit" disabled={saving}>{saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} {['pending', 'rejected'].includes(profile.verification_status) ? 'ذخیره و ارسال برای بررسی' : 'ذخیره اطلاعات کسب‌وکار'}</Button>
  </form>;
}
