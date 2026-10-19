'use client';

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Loader2, Pencil, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BusinessMember } from '@/lib/business-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { useAuth, type AuthUser } from '@/stores/auth';
import { createBusinessTeamStore } from '@/stores/business-team';

const roleLabels: Record<BusinessMember['role'], string> = {
  manager: 'مدیر', listing_manager: 'مدیر آگهی‌ها', sales: 'کارشناس فروش',
};
function RoleSelect({ value, onChange }: { value: BusinessMember['role']; onChange: (role: BusinessMember['role']) => void }) {
  return <Select value={value} onValueChange={value => onChange(value as BusinessMember['role'])}>
    <SelectTrigger aria-label="سمت عضو"><SelectValue /></SelectTrigger>
    <SelectContent>{Object.entries(roleLabels).map(([role, label]) => <SelectItem key={role} value={role}>{label}</SelectItem>)}</SelectContent>
  </Select>;
}
export function BusinessTeamPanel() {
  const user = useAuth(state => state.currentUser);
  const access = user?.businessAccess;
  if (!user || !access?.can_manage_members) return <Card className="p-8 text-center text-sm text-muted-foreground">شما مجوز مدیریت اعضای این کسب‌وکار را ندارید.</Card>;
  return <TeamEditor key={`${user.id}:${access.id}:${access.is_owner}:${access.can_manage_listings}:${access.can_manage_members}`} user={user} />;
}
function TeamEditor({ user }: { user: AuthUser }) {
  const [store] = useState(createBusinessTeamStore);
  const { members, loading, saving, loaded, next, loadError, mutationError, load, add, update, remove } = useStore(store);
  const access = user.businessAccess!;
  const canGrantListings = access.is_owner || access.can_manage_listings;
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<BusinessMember['role']>('sales');
  const [canManageListings, setCanManageListings] = useState(canGrantListings);
  const [canManageMembers, setCanManageMembers] = useState(false);
  const [editing, setEditing] = useState<BusinessMember | null>(null);
  const [deleting, setDeleting] = useState<BusinessMember | null>(null);
  const busy = loading || saving;
  useEffect(() => { void load(true); }, [load]);
  const refreshOwnAccess = async (member: BusinessMember) => {
    if (member.user === user.id) await useAuth.getState().refreshSession();
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const result = await add({ phoneNumber: phone, role, canManageListings, canManageMembers });
    if (result) setPhone('');
  };
  const saveEdit = async () => {
    if (!editing) return;
    const result = await update(editing.id, { role: editing.role, status: editing.status,
      can_manage_listings: editing.can_manage_listings, can_manage_members: editing.can_manage_members });
    if (result) { setEditing(null); await refreshOwnAccess(result); }
  };
  const confirmDelete = async () => {
    if (!deleting) return;
    if (await remove(deleting.id)) { setDeleting(null); await refreshOwnAccess(deleting); }
  };
  return <div className="grid items-start gap-5 lg:grid-cols-[320px_1fr]">
    <Card><CardHeader><CardTitle className="text-base">افزودن عضو تیم</CardTitle></CardHeader>
      <CardContent><form onSubmit={submit}><fieldset disabled={busy} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="member-phone">شماره موبایل کاربر</Label><Input id="member-phone" value={phone} onChange={event => setPhone(normalizeAuthDigits(event.target.value))} type="tel" dir="ltr" placeholder="0912..." required /></div>
        <p className="text-xs text-muted-foreground">کاربر باید از قبل در سایت حساب فعال داشته باشد.</p>
        <RoleSelect value={role} onChange={setRole} />
        <label className="flex items-center gap-2 text-sm"><Checkbox disabled={!canGrantListings} checked={canManageListings} onCheckedChange={value => setCanManageListings(value === true)} /> مدیریت آگهی‌ها</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={canManageMembers} onCheckedChange={value => setCanManageMembers(value === true)} /> مدیریت اعضا</label>
        <p className="text-xs text-muted-foreground">سمت نمایشی است؛ اختیارات با گزینه‌های دسترسی تعیین می‌شوند.</p>
        <Button type="submit" className="w-full" disabled={busy || !phone.trim()}>{saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} افزودن</Button>
      </fieldset></form>{mutationError && !editing && !deleting && <p role="alert" className="mt-3 text-sm text-red-700">{mutationError}</p>}</CardContent>
    </Card>
    <Card><CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="flex items-center gap-2 text-base"><Users className="size-5" /> اعضای تیم</CardTitle><Button size="sm" variant="outline" disabled={busy} onClick={() => void load(true)}><RefreshCw className="size-4" /> تازه‌سازی</Button></CardHeader>
      <CardContent>
        {loadError && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 text-sm text-red-700">{loadError}<Button variant="outline" size="sm" disabled={busy} onClick={() => void load(!loaded)}>تلاش دوباره</Button></div>}
        {members.length === 0 && loading ? <div role="status" className="flex justify-center p-8"><Loader2 className="size-5 animate-spin" /></div> : loaded && !loadError && members.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">هنوز عضوی اضافه نشده است.</p> : <div className="divide-y">{members.map(member => <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0"><p className="break-words font-medium">{member.user_name}</p><p className="text-xs text-muted-foreground" dir="ltr">{member.phone_number}</p><p className="mt-1 text-xs text-muted-foreground">{roleLabels[member.role]} · {member.status === 'active' ? 'فعال' : 'غیرفعال'}</p><p className="mt-1 text-xs text-muted-foreground">{member.can_manage_listings ? 'مدیریت آگهی‌ها' : 'بدون مدیریت آگهی'} · {member.can_manage_members ? 'مدیریت اعضا' : 'بدون مدیریت اعضا'}</p></div>
          <div className="flex gap-1"><Button variant="ghost" size="icon" disabled={busy} onClick={() => { store.setState({ mutationError: '' }); setEditing({ ...member }); }} aria-label={`ویرایش دسترسی ${member.user_name}`}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" disabled={busy} className="text-red-600" onClick={() => { store.setState({ mutationError: '' }); setDeleting(member); }} aria-label={`حذف دسترسی ${member.user_name}`}><Trash2 className="size-4" /></Button></div>
        </div>)}</div>}
        {next && <Button variant="outline" className="mt-4 w-full" disabled={busy} onClick={() => void load()}>{loading && <Loader2 className="size-4 animate-spin" />} نمایش اعضای بیشتر</Button>}
      </CardContent>
    </Card>
    <Dialog open={Boolean(editing)} onOpenChange={open => { if (!open && !saving) setEditing(null); }}><DialogContent dir="rtl"><DialogHeader><DialogTitle>ویرایش دسترسی عضو</DialogTitle><DialogDescription>{editing?.user_name} · تغییر دسترسی از زمان ذخیره اعمال می‌شود.</DialogDescription></DialogHeader>
      {editing && <fieldset disabled={saving} className="space-y-4">
        <RoleSelect value={editing.role} onChange={role => setEditing({ ...editing, role })} />
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={editing.status === 'active'} onCheckedChange={value => setEditing({ ...editing, status: value === true ? 'active' : 'disabled' })} /> عضویت فعال</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox disabled={!canGrantListings && !editing.can_manage_listings} checked={editing.can_manage_listings} onCheckedChange={value => setEditing({ ...editing, can_manage_listings: value === true })} /> مدیریت آگهی‌ها</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={editing.can_manage_members} onCheckedChange={value => setEditing({ ...editing, can_manage_members: value === true })} /> مدیریت اعضا</label>
        {editing.user === user.id && <p className="text-sm text-amber-700">این عضو حساب شماست؛ با لغو دسترسی مدیریت، این بخش بسته می‌شود.</p>}
      </fieldset>}{mutationError && <p role="alert" className="text-sm text-red-700">{mutationError}</p>}
      <DialogFooter><Button variant="outline" disabled={saving} onClick={() => setEditing(null)}>انصراف</Button><Button disabled={saving} onClick={() => void saveEdit()}>{saving && <Loader2 className="size-4 animate-spin" />} ذخیره دسترسی</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={Boolean(deleting)} onOpenChange={open => { if (!open && !saving) setDeleting(null); }}><DialogContent dir="rtl"><DialogHeader><DialogTitle>حذف دسترسی عضو</DialogTitle><DialogDescription>دسترسی «{deleting?.user_name}» به این کسب‌وکار حذف شود؟ حساب کاربری او باقی می‌ماند.</DialogDescription></DialogHeader>{mutationError && <p role="alert" className="text-sm text-red-700">{mutationError}</p>}<DialogFooter><Button variant="outline" disabled={saving} onClick={() => setDeleting(null)}>انصراف</Button><Button variant="destructive" disabled={saving} onClick={() => void confirmDelete()}>{saving && <Loader2 className="size-4 animate-spin" />} حذف دسترسی</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
