'use client';

import { useEffect, useRef, useState } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { changeAdminUserAccess, fetchAdminUserAccess, type AdminUser, type AdminUserAccess } from '@/lib/admin-users-api';
import type { UserRole } from '@/lib/account-api';
import { Button } from '@/components/ui/button';

export function AdminUserAccessForm({ userId, onSaved, onSynced, onBusyChange }: { userId: number; onSaved: (user: AdminUser) => void; onSynced: (user: AdminUser) => void; onBusyChange: (busy: boolean) => void }) {
  const [data, setData] = useState<AdminUserAccess | null>(null);
  const [role, setRole] = useState<UserRole | ''>('');
  const [active, setActive] = useState(true);
  const [note, setNote] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const lock = useRef(false), alive = useRef(true);
  const session = getAuthSessionVersion();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (useInputsChanged([userId, attempt, session])) {
    setData(null); setLoading(true); setError(''); setConfirming(false); setStale(false);
  }
  useEffect(() => {
    const controller = new AbortController();
    fetchAdminUserAccess(userId, controller.signal).then(result => {
      if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
      setData(result); setRole(result.user.role || ''); setActive(result.user.is_active); onSynced(result.user);
    }).catch(reason => {
      if (!controller.signal.aborted && session === getAuthSessionVersion()) setError(reason instanceof Error ? reason.message : 'دریافت وضعیت دسترسی انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted && session === getAuthSessionVersion()) setLoading(false); });
    return () => controller.abort();
  }, [userId, attempt, session, onSynced]);

  async function save() {
    if (!data?.can_manage || lock.current || stale || note.trim().length < 5) return;
    lock.current = true; setSaving(true); onBusyChange(true); setError(''); setMessage('');
    try {
      const result = await changeAdminUserAccess(userId, { version: data.version, admin_note: note.trim(), ...(role && role !== data.user.role ? { role } : {}), ...(active !== data.user.is_active ? { is_active: active } : {}) });
      if (!alive.current || session !== getAuthSessionVersion()) return;
      setData(result); setRole(result.user.role || ''); setActive(result.user.is_active); setConfirming(false); setNote('');
      setMessage('تغییرات ذخیره و نشست‌های قبلی کاربر باطل شدند.'); onSaved(result.user);
    } catch (reason) {
      if (!alive.current || session !== getAuthSessionVersion()) return;
      setConfirming(false);
      if (reason instanceof ApiError && [403, 409].includes(reason.status)) setStale(true);
      setError(reason instanceof Error ? reason.message : 'تغییر دسترسی ذخیره نشد.');
    } finally {
      lock.current = false;
      if (alive.current && session === getAuthSessionVersion()) { setSaving(false); onBusyChange(false); }
    }
  }
  const changed = Boolean(data && ((role && role !== data.user.role) || active !== data.user.is_active));
  return <section aria-label="مدیریت دسترسی کاربر" className="mt-6 space-y-4 rounded-xl border p-4">
    <h3 className="font-bold">نقش و وضعیت حساب</h3>
    {loading && <p role="status" className="text-sm">در حال دریافت دسترسی‌ها…</p>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!loading && (!data || stale) && <Button type="button" variant="outline" disabled={saving} onClick={() => setAttempt(value => value + 1)}>دریافت وضعیت تازه</Button>}
    {data && !data.can_manage && <p className="text-sm leading-7 text-muted-foreground">{data.reason}</p>}
    {data?.can_manage && <form onSubmit={event => { event.preventDefault(); if (changed && !stale && note.trim().length >= 5) setConfirming(true); }} className="space-y-4">
      <fieldset disabled={saving || stale || confirming} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="grid min-w-0 gap-2 text-sm">نقش کاربر<select aria-label="نقش جدید کاربر" value={role} onChange={event => { setRole(event.target.value as UserRole); setMessage(''); }} className="h-10 min-w-0 rounded-lg border bg-background px-2"><option value="" disabled>تعیین نقش</option>{data.roles.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="flex items-center gap-2 text-sm"><input aria-label="حساب کاربر فعال باشد" type="checkbox" checked={active} onChange={event => { setActive(event.target.checked); setMessage(''); }} />حساب کاربر فعال باشد</label>
        <label className="grid gap-2 text-sm sm:col-span-2">دلیل تغییر<textarea aria-label="دلیل تغییر دسترسی" required minLength={5} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} className="min-h-24 w-full rounded-lg border p-2" /></label>
      </fieldset>
      <p className="text-xs leading-6 text-muted-foreground">غیرفعال‌کردن حساب، ورود و نشست‌های کاربر را متوقف می‌کند. پس از تغییر نقش یا وضعیت، کاربر برای ادامه باید دوباره وارد شود.</p>
      {role && role !== data.user.role && [role, data.user.role].some(value => value === 'gallery' || value === 'agency') && <p className="text-xs leading-6 text-amber-800">تغییر نقش تجاری، تأیید مجدد اطلاعات مجموعه را لازم می‌کند؛ تا آن زمان، نمایش عمومی مجموعه و آگهی‌های تجاری متوقف می‌شود.</p>}
      {confirming ? <div className="space-y-3 rounded-lg bg-muted/40 p-3"><p className="break-words text-sm">تغییر دسترسی «{data.user.display_name}» به نقش {data.roles.find(item => item.value === role)?.label || data.user.role_label || 'تعیین‌نشده'} و وضعیت {active ? 'فعال' : 'غیرفعال'} را تأیید می‌کنید؟</p><div className="flex flex-wrap gap-2"><Button type="button" disabled={saving} onClick={() => void save()}>{saving ? 'در حال ذخیره…' : 'تأیید و اعمال تغییرات'}</Button><Button type="button" variant="outline" disabled={saving} onClick={() => setConfirming(false)}>بازگشت به ویرایش</Button></div></div> : <Button type="submit" disabled={!changed || saving || stale || note.trim().length < 5}>بررسی تغییرات</Button>}
    </form>}
  </section>;
}
