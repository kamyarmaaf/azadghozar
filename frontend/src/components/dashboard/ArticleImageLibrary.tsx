'use client';
import { useEffect, useRef, useState } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { listArticleImages, type ArticleImagePage } from '@/lib/article-images-api';
import { articleImageSource } from '@/components/magazine/ArticleMarkdown';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ArticleImageLibrary({ revision, disabled, upload, insert }: { revision: number; disabled: boolean; upload: (file: File, alt: string) => Promise<string>; insert: (url: string, alt: string, title?: string) => void }) {
  const [query, setQuery] = useState(''), [page, setPage] = useState(1), [attempt, setAttempt] = useState(0), [data, setData] = useState<ArticleImagePage | null>(null);
  const [error, setError] = useState(''), [uploadError, setUploadError] = useState(''), [loading, setLoading] = useState(true), [alt, setAlt] = useState(''), [title, setTitle] = useState('');
  const file = useRef<HTMLInputElement | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (useInputsChanged([query, page, attempt, revision])) { setLoading(true); setData(null); setError(''); }
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void listArticleImages(page, query, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت تصاویر انجام نشد.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); }); }, query ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, page, attempt, revision]);
  async function add() {
    const selected = file.current?.files?.[0]; setUploadError('');
    if (!selected || !alt.trim()) { setUploadError('تصویر و متن جایگزین آن را وارد کنید.'); return; }
    try { const url = await upload(selected, alt.trim()); if (alive.current) { insert(url, alt.trim(), title); if (file.current) file.current.value = ''; setAlt(''); setTitle(''); setPage(1); } }
    catch (reason) { if (alive.current) setUploadError(reason instanceof Error ? reason.message : 'بارگذاری تصویر انجام نشد.'); }
  }
  return <section aria-label="کتابخانهٔ تصاویر مقاله" className="min-w-0 space-y-4 rounded-xl border bg-white p-4">
    <h4 className="font-bold">کتابخانهٔ تصاویر</h4><div className="grid min-w-0 gap-3 sm:grid-cols-2"><label className="grid min-w-0 gap-1 text-sm">فایل تصویر جدید<Input ref={file} type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} /></label><label className="grid min-w-0 gap-1 text-sm">متن جایگزین تصویر جدید<Input value={alt} maxLength={300} disabled={disabled} onChange={event => setAlt(event.target.value)} /></label><label className="grid min-w-0 gap-1 text-sm">توضیح زیر تصویر جدید<Input value={title} maxLength={500} disabled={disabled} onChange={event => setTitle(event.target.value)} /></label><Button type="button" disabled={disabled} className="self-end" onClick={() => void add()}>بارگذاری و درج در متن</Button></div><p className="text-xs text-muted-foreground">JPEG، PNG یا WebP · حداکثر ۵ مگابایت؛ فایل ذخیره‌شده به WebP فشرده تبدیل می‌شود.</p>
    {uploadError && <p role="alert" className="text-sm text-red-700">{uploadError}</p>}
    <label className="grid gap-1 text-sm">جست‌وجوی تصاویر<Input value={query} maxLength={100} disabled={disabled} onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
    {error && <div role="alert" className="space-y-2 text-sm text-red-700"><p>{error}</p><Button type="button" size="sm" variant="outline" onClick={() => setAttempt(value => value + 1)}>دریافت دوبارهٔ تصاویر</Button></div>}
    {loading ? <p role="status">در حال دریافت تصاویر…</p> : data && <div className="grid max-h-[28rem] min-w-0 gap-3 overflow-y-auto overscroll-contain p-1 sm:grid-cols-2 xl:grid-cols-3">{data.results.map(image => <div data-library-image={image.id} key={image.id} className="min-w-0 space-y-2 rounded-lg border p-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={articleImageSource(image.url)} alt={image.alt_text} loading="lazy" width={image.width} height={image.height} className="h-28 w-full rounded-lg object-contain" />
      <p className="break-all text-xs">{image.original_name}</p><p className="text-xs text-muted-foreground">{image.width.toLocaleString('fa-IR')} × {image.height.toLocaleString('fa-IR')} · {Math.ceil(image.size / 1024).toLocaleString('fa-IR')} کیلوبایت</p><Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => insert(image.url, image.alt_text || image.original_name)}>درج در متن</Button></div>)}{!data.results.length && <p className="text-sm text-muted-foreground">تصویری پیدا نشد.</p>}</div>}
    <div className="flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant="outline" disabled={disabled || loading || page <= 1} onClick={() => setPage(value => value - 1)}>قبلی</Button><span className="text-xs">صفحه {page.toLocaleString('fa-IR')}</span><Button type="button" size="sm" variant="outline" disabled={disabled || loading || !data?.next} onClick={() => setPage(value => value + 1)}>بعدی</Button></div>
  </section>;
}
