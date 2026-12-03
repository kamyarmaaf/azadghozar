'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { searchAdmin } from '@/lib/admin-plans-api';
import type { AdminUser } from '@/lib/admin-users-api';
import { AdminUserDetailsDialog } from './AdminUserDetailsDialog';
import { adminSections } from './AdminOverview';
import { useNavigation } from '@/stores/navigation';

export function AdminGlobalSearch({ onSection }: { onSection: (value: string) => void }) {
  const [query, setQuery] = useState(''); const [open, setOpen] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof searchAdmin>> | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0); const [user, setUser] = useState<AdminUser | null>(null);
  const [input, setInput] = useState<HTMLInputElement | null>(null);
  const navigate = useNavigation(s => s.navigateTo);
  const text = query.trim();
  const sections = text ? adminSections.filter(s => s.label.replace(/\u200c/g, ' ').includes(text.replace(/\u200c/g, ' '))) : [];
  if (useInputsChanged([text, open, attempt])) {
      setData(null);
      setError('');
  }
  const searchable = open && (text.length >= 2 || /^[0-9۰-۹٠-٩]+$/.test(text));
  if (useInputsChanged([text, open, attempt])) {
      setLoading(searchable);
  }
  useEffect(() => {

    if (!searchable) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchAdmin(text, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
        .catch(e => { if (!controller.signal.aborted) setError(e.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [text, open, attempt, searchable]);
  return <>
    <div className="relative min-w-[9rem] max-w-xl flex-1" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[#786f68]" />
      <Input ref={setInput} type="search" maxLength={100} value={query} onFocus={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setOpen(true); }} aria-label="جست‌وجوی کاربران، آگهی‌ها و بخش‌های پنل" placeholder="جست‌وجوی کاربر، آگهی یا بخش…" className="h-11 border-[#302218]/10 bg-[#f7f4ef] pr-9 focus-visible:ring-[#b58a50]" />
      {open && text && <div role="region" aria-label="نتایج جست‌وجوی مدیر" className="absolute inset-x-0 top-full z-40 mt-2 max-h-[65dvh] overflow-y-auto rounded-xl border border-[#302218]/10 bg-white p-2 shadow-lg">
        {sections.length > 0 && <div className="border-b pb-2"><h3 className="p-2 text-xs text-muted-foreground">بخش‌های پنل</h3>{sections.map(s => <button type="button" key={s.value} onClick={() => { setOpen(false); setQuery(''); onSection(s.value); }} className="block w-full rounded-lg p-2 text-start text-sm hover:bg-[#f7f4ef]">{s.label}</button>)}</div>}
        {loading && <p role="status" className="p-3 text-sm">در حال جست‌وجو…</p>}
        {error && <div role="alert" className="p-3 text-sm text-red-700">{error}<button type="button" className="ms-2 underline" onClick={() => setAttempt(v => v+1)}>تلاش دوباره</button></div>}
        {data && <><h3 className="p-2 text-xs text-muted-foreground">کاربران</h3>{data.users.length === 0 && <p className="px-2 pb-2 text-xs text-muted-foreground">کاربری پیدا نشد.</p>}{data.users.map(u => <button type="button" key={u.id} className="block w-full rounded-lg p-2 text-start text-sm hover:bg-[#f7f4ef]" onClick={() => { setUser(u); setOpen(false); }}><span className="block break-words font-medium">{u.display_name}</span><span className="text-xs text-muted-foreground">شناسه {u.id.toLocaleString('fa-IR')} · {u.phone_number || 'بدون موبایل'}</span></button>)}
          <h3 className="border-t p-2 text-xs text-muted-foreground">آگهی‌ها</h3>{data.listings.length === 0 && <p className="px-2 pb-2 text-xs text-muted-foreground">آگهی‌ای پیدا نشد.</p>}{data.listings.map(car => <button type="button" key={car.id} className="block w-full rounded-lg p-2 text-start text-sm hover:bg-[#f7f4ef]" onClick={() => { setOpen(false); navigate('vehicle-details', { vehicleId: car.id }); }}><span className="block break-words">{car.brand_name} {car.model_name}</span><span className="text-xs text-muted-foreground">آگهی {car.id.toLocaleString('fa-IR')} · مدل {car.production_year.toLocaleString('fa-IR', { useGrouping: false })}</span></button>)}
          {(data.more_users || data.more_listings) && <p className="border-t p-2 text-xs leading-6 text-muted-foreground">۵ نتیجهٔ اول هر گروه نمایش داده شده؛ برای نتیجهٔ دقیق‌تر عبارت را کامل‌تر کنید.</p>}
        </>}
        {!loading && !error && !data && sections.length === 0 && <p className="p-3 text-xs text-muted-foreground">حداقل دو حرف یا یک شناسه وارد کنید.</p>}
      </div>}
    </div>
    {user && input && <AdminUserDetailsDialog user={user} returnFocusTo={input} onClose={() => setUser(null)} />}
  </>;
}
