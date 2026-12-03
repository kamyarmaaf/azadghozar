'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { fetchAdminUsers, type AdminUser } from '@/lib/admin-users-api';
import type { UserRole } from '@/lib/account-api';
import { roleLabels } from '@/stores/auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminUserDetailsDialog } from '@/components/dashboard/AdminUserDetailsDialog';

export function AdminUsersPanel({ onChanged }: { onChanged?: () => void } = {}) {
  const [role, setRole] = useState<UserRole | ''>('');
  const [active, setActive] = useState('');
  const [phone, setPhone] = useState('');
  const [items, setItems] = useState<AdminUser[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ user: AdminUser; trigger: HTMLButtonElement } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previous, setPrevious] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [retry, setRetry] = useState(0);

  function resetPage() {
    setCursor(null);
    setPageNumber(1);
    setItems([]);
    setNext(null);
    setPrevious(null);
    setSelected(null);
    setLoading(true);
    setError('');
  }

  function changePage(url: string | null, number: number) {
    if (!url || loading) return;
    setItems([]);
    setNext(null);
    setPrevious(null);
    setSelected(null);
    setError('');
    setLoading(true);
    setCursor(url);
    setPageNumber(number);
  }

  if (useInputsChanged([role, active, phone, cursor, retry])) {
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();


    const timer = window.setTimeout(() => {
      void fetchAdminUsers({
        role: role || undefined,
        active: active ? active === 'true' : undefined,
        phone,
        nextUrl: cursor || undefined,
        signal: controller.signal,
      }).then((page) => {
        if (controller.signal.aborted) return;
        if (cursor && page.results.length === 0) { setCursor(null); setPageNumber(1); return; }
        setItems(page.results);
        setNext(page.next);
        setPrevious(page.previous);
      }).catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : 'دریافت کاربران ناموفق بود.');
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    }, cursor ? 0 : 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [role, active, phone, cursor, retry]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">کاربران واقعی سامانه</CardTitle>
        <p className="text-xs text-muted-foreground">صفحه‌های ۲۰تایی بدون شمارش کل کاربران؛ جست‌وجو و فیلتر در سرور</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <div className="relative grow sm:grow-0">
            <Search className="absolute right-3 top-2.5 size-4 text-muted-foreground" />
            <Input value={phone} onChange={(e) => { resetPage(); setPhone(e.target.value); }} placeholder="شماره موبایل کامل" inputMode="tel" className="pr-9" maxLength={20} />
          </div>
          <select aria-label="فیلتر نقش" value={role} onChange={(e) => { resetPage(); setRole(e.target.value as UserRole | ''); }} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">
            <option value="">همه نقش‌ها</option>
            {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="فیلتر وضعیت" value={active} onChange={(e) => { resetPage(); setActive(e.target.value); }} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">
            <option value="">همه وضعیت‌ها</option><option value="true">فعال</option><option value="false">غیرفعال</option>
          </select>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {error && <p role="alert" className="m-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error} <Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</Button></p>}
        {loading && items.length === 0 && <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />در حال دریافت...</p>}
        {!loading && items.length === 0 && !error && <p className="p-6 text-sm text-muted-foreground">کاربری مطابق فیلتر یافت نشد.</p>}
        {items.length > 0 && <div className="overflow-x-auto"><Table>
          <TableHeader><TableRow><TableHead className="text-right">نام</TableHead><TableHead className="text-right">موبایل</TableHead><TableHead className="text-right">نقش</TableHead><TableHead className="text-right">وضعیت</TableHead><TableHead className="text-right">عضویت</TableHead><TableHead className="text-right">جزئیات</TableHead></TableRow></TableHeader>
          <TableBody>{items.map((user) => <TableRow key={user.id}>
            <TableCell className="font-medium">{user.display_name}</TableCell>
            <TableCell dir="ltr" className="text-right">{user.phone_number || '—'}</TableCell>
            <TableCell>{user.role ? (roleLabels[user.role] || user.role_label) : 'تعیین‌نشده'}</TableCell>
            <TableCell><Badge variant="outline" className={user.is_active ? 'text-emerald-700' : 'text-red-700'}>{user.is_active ? 'فعال' : 'غیرفعال'}</Badge></TableCell>
            <TableCell>{new Intl.DateTimeFormat('fa-IR').format(new Date(user.date_joined))}</TableCell>
            <TableCell><Button type="button" size="sm" variant="ghost" aria-label={`مشاهده اطلاعات ${user.display_name}`} onClick={(event) => setSelected({ user, trigger: event.currentTarget })}>مشاهده</Button></TableCell>
          </TableRow>)}</TableBody>
        </Table></div>}
        {selected && <AdminUserDetailsDialog key={selected.user.id} user={selected.user} returnFocusTo={selected.trigger} onClose={() => setSelected(null)} onUserChanged={updated => {
          setSelected(current => current ? { ...current, user: updated } : current);
          setItems(current => current.map(item => item.id === updated.id ? updated : item).filter(item => (!role || item.role === role) && (!active || item.is_active === (active === 'true'))));
          setRetry(value => value + 1); onChanged?.();
        }} />}
        <nav aria-label="صفحه‌بندی کاربران" className="flex flex-wrap items-center justify-center gap-3 border-t p-4">
          <Button type="button" variant="outline" disabled={!previous || loading} onClick={() => changePage(previous, Math.max(1, pageNumber - 1))}>قبلی</Button>
          <span className="text-sm" aria-live="polite">صفحه {new Intl.NumberFormat('fa-IR').format(pageNumber)}</span>
          <Button type="button" variant="outline" disabled={!next || loading} onClick={() => changePage(next, pageNumber + 1)}>بعدی</Button>
        </nav>
      </CardContent>
    </Card>
  );
}
