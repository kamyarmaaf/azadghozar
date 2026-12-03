'use client';

import { useEffect, useState } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { catalogTitle, fetchAdminCatalog, type CatalogPage, type CatalogParent } from '@/lib/admin-catalog-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function CatalogParentLookup({ kind, value, onChange }: { kind: 'brands' | 'models'; value: CatalogParent | null; onChange: (choice: CatalogParent) => void }) {
  const [query, setQuery] = useState(''), [page, setPage] = useState(1), [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<CatalogPage | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const title = kind === 'brands' ? 'برند والد' : 'مدل والد';
  if (useInputsChanged([kind, query, page, attempt])) { setData(null); setLoading(true); setError(''); }
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchAdminCatalog(kind, { q: query, page, active: '', ordering: '' }, controller.signal)
        .then(result => { if (!controller.signal.aborted) setData(result); })
        .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت گزینه‌ها انجام نشد.'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, query ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [kind, query, page, attempt]);
  return <div className="space-y-2 rounded-xl border p-3 sm:col-span-2">
    <label className="grid gap-2 text-sm">جست‌وجوی {title}<Input aria-label={`جست‌وجوی ${title}`} value={query} maxLength={100} onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
    <label className="grid gap-2 text-sm">{title}<select aria-label={`انتخاب ${title}`} className="h-10 min-w-0 max-w-full rounded-lg border bg-background px-2" value={value?.id || ''} disabled={loading || Boolean(error)} onChange={event => {
      const selected = data?.results.find(row => row.id === Number(event.target.value));
      if (selected) onChange({ id: selected.id, label: catalogTitle(selected) });
    }}><option value="">انتخاب کنید</option>{value && !data?.results.some(row => row.id === value.id) && <option value={value.id}>{value.label}</option>}{data?.results.map(row => <option key={row.id} value={row.id}>{catalogTitle(row)}{row.brand_name ? ` · ${row.brand_name}` : ''}{!row.is_active ? ' (غیرفعال)' : ''}</option>)}</select></label>
    {loading && <p role="status" className="text-xs">در حال دریافت گزینه‌ها…</p>}
    {error && <div role="alert" className="space-y-2 text-xs text-red-700"><p>{error}</p><Button type="button" size="sm" variant="outline" onClick={() => setAttempt(value => value + 1)}>تلاش دوباره برای گزینه‌ها</Button></div>}
    {!loading && !error && !data?.results.length && <p className="text-xs text-muted-foreground">گزینه‌ای پیدا نشد؛ جست‌وجو را تغییر دهید یا ابتدا {kind === 'brands' ? 'برند' : 'مدل'} را ثبت کنید.</p>}
    <div className="flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant="outline" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>گزینه‌های قبلی</Button><span className="text-xs">صفحه {page.toLocaleString('fa-IR')}</span><Button type="button" size="sm" variant="outline" disabled={loading || !data?.next} onClick={() => setPage(value => value + 1)}>گزینه‌های بعدی</Button></div>
  </div>;
}
