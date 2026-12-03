'use client';
import dynamic from 'next/dynamic';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MDXEditorMethods } from '@mdxeditor/editor';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { getAuthSessionVersion } from '@/lib/api';
import { articleImages, articleImageMarkdown, moveArticleImage, replaceArticleImage, type InlineArticleImage } from '@/lib/article-markdown';
import { uploadArticleImage } from '@/lib/article-images-api';
import { ArticleMarkdown, articleImageSource } from '@/components/magazine/ArticleMarkdown';
import { ArticleImageLibrary } from './ArticleImageLibrary';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const VisualEditor = dynamic(() => import('./ArticleVisualEditor'), { ssr: false, loading: () => <p role="status" className="p-4">در حال بارگذاری ویرایشگر دیداری…</p> });
class EditorBoundary extends Component<{ children: ReactNode; onFallback: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Button type="button" variant="outline" onClick={this.props.onFallback}>ادامهٔ ویرایش در کد متن</Button> : this.props.children; }
}
export function ArticleTextEditor({ initialValue, disabled, onBusy }: { initialValue: string; disabled: boolean; onBusy: (busy: boolean) => void }) {
  const [markdown, setMarkdown] = useState(initialValue), [mode, setMode] = useState('visual'), [warning, setWarning] = useState('');
  const [library, setLibrary] = useState(false), [inspect, setInspect] = useState(false), [imagePage, setImagePage] = useState(0), [revision, setRevision] = useState(0);
  const [uploading, setUploading] = useState(false);
  const visual = useRef<MDXEditorMethods | null>(null), source = useRef<HTMLTextAreaElement | null>(null), upload = useRef<AbortController | null>(null), alive = useRef(true);
  const images = articleImages(markdown), busy = disabled || uploading;
  const currentPage = Math.min(imagePage, Math.max(0, Math.ceil(images.length / 10) - 1));
  useEffect(() => { alive.current = true; return () => { alive.current = false; upload.current?.abort(); }; }, []);
  function fallback() { setWarning('متن فعلی حفظ شده است. این قالب را از «کد متن» ویرایش کنید یا دوباره ویرایش دیداری را باز کنید.'); setMode('source'); }
  function replace(value: string) { setMarkdown(value); visual.current?.setMarkdown(value); }
  function insert(url: string, alt: string, title = '') {
    const text = '\n\n' + articleImageMarkdown({ url, alt, title }) + '\n\n';
    if (mode === 'visual' && visual.current) {
      const editor = visual.current, session = getAuthSessionVersion();
      const current = () => alive.current && visual.current === editor && session === getAuthSessionVersion();
      // Upload completion must first commit readOnly=false; focus then establishes Lexical's active editor.
      window.requestAnimationFrame(() => {
        if (!current()) return;
        editor.focus(undefined, { defaultSelection: 'rootEnd', preventScroll: true });
        window.setTimeout(() => {
          if (!current()) return;
          const before = editor.getMarkdown(); editor.insertMarkdown(text);
          window.requestAnimationFrame(() => {
            if (current() && editor.getMarkdown() === before) { const next = before + text; setMarkdown(next); editor.setMarkdown(next); }
          });
        }, 0);
      });
    }
    else {
      const start = source.current?.selectionStart ?? markdown.length, end = source.current?.selectionEnd ?? start;
      setMarkdown(markdown.slice(0, start) + text + markdown.slice(end));
    }
    setInspect(true);
  }
  async function uploadFile(file: File, alt = '') {
    if (upload.current) throw new Error('ابتدا بارگذاری فعلی را تمام کنید.');
    const controller = new AbortController(), session = getAuthSessionVersion(); upload.current = controller; setUploading(true); onBusy(true); setWarning('');
    try { const asset = await uploadArticleImage(file, alt, controller.signal); if (controller.signal.aborted) throw new Error('بارگذاری لغو شد.'); if (alive.current) setRevision(value => value + 1); return asset.url; }
    catch (error) { if (alive.current && !controller.signal.aborted && session === getAuthSessionVersion()) setWarning(error instanceof Error ? error.message : 'بارگذاری تصویر انجام نشد.'); throw error; }
    finally { upload.current = null; if (alive.current && session === getAuthSessionVersion()) { setUploading(false); onBusy(false); } }
  }
  async function pasteImages(files: File[]) {
    for (const file of files) { try { const url = await uploadFile(file, file.name); if (!alive.current) return; insert(url, file.name); } catch { /* The upload error is already shown and the existing draft is retained. */ return; } }
  }
  return <section aria-label="ویرایشگر متن مقاله" className="min-w-0 space-y-3 sm:col-span-2" onPasteCapture={event => {
    if (mode !== 'visual' || !(event.target as HTMLElement).closest('[contenteditable]') || !event.clipboardData.files.length) return;
    event.preventDefault(); event.stopPropagation(); if (!busy) void pasteImages(Array.from(event.clipboardData.files));
  }} onDropCapture={event => {
    if (mode !== 'visual' || !event.dataTransfer.files.length) return;
    event.preventDefault(); event.stopPropagation(); if (!busy) void pasteImages(Array.from(event.dataTransfer.files));
  }}>
    <p className="font-semibold">متن مقاله *</p><input type="hidden" name="content" value={markdown} />
    <div className="flex flex-wrap gap-2">{[['visual', 'ویرایش دیداری'], ['source', 'کد متن'], ['preview', 'پیش‌نمایش مقاله']].map(([value, label]) => <Button key={value} type="button" size="sm" variant={mode === value ? 'default' : 'outline'} aria-pressed={mode === value} disabled={busy} onClick={() => setMode(value)}>{label}</Button>)}<Button type="button" size="sm" variant="outline" disabled={busy} aria-expanded={library} onClick={() => setLibrary(value => !value)}>کتابخانهٔ تصاویر</Button><Button type="button" size="sm" variant="outline" disabled={busy} aria-expanded={inspect} onClick={() => setInspect(value => !value)}>تصاویر داخل متن ({images.length.toLocaleString('fa-IR')})</Button></div>
    {warning && <p role="alert" className="text-sm text-amber-800">{warning}</p>}
    {uploading && <p role="status">در حال بارگذاری و فشرده‌سازی تصویر…</p>}
    {mode === 'visual' && <EditorBoundary onFallback={fallback}><VisualEditor editorRef={visual} markdown={markdown} disabled={busy} onChange={setMarkdown} onError={fallback} /></EditorBoundary>}
    {mode === 'source' && <textarea ref={source} aria-label="کد متن مقاله" className="min-h-80 w-full rounded-xl border p-4 leading-8" disabled={busy} value={markdown} onChange={event => setMarkdown(event.target.value)} />}
    {mode === 'preview' && <div aria-label="پیش‌نمایش متن مقاله" className="rounded-xl border bg-white p-4"><ArticleMarkdown>{markdown}</ArticleMarkdown></div>}
    <p className="text-xs leading-6 text-muted-foreground">متن را مستقیم ویرایش کنید. برای تیتر، فهرست، لینک و تصویر از نوار ابزار استفاده کنید. تنظیمات تصویر و توضیح زیر آن در «تصاویر داخل متن» هم در دسترس است.</p>
    {library && <ArticleImageLibrary revision={revision} disabled={busy} upload={uploadFile} insert={insert} />}
    {inspect && <div aria-label="مدیریت تصاویر متن" className="space-y-3 rounded-xl border p-3"><h4 className="font-bold">تصاویر داخل متن</h4>{!images.length && <p className="text-sm text-muted-foreground">هنوز تصویری در متن نیست.</p>}{images.slice(currentPage * 10, currentPage * 10 + 10).map(image => <InlineImageCard key={`${image.start}:${image.url}:${image.alt}:${image.title}`} image={image} disabled={busy} apply={value => replace(replaceArticleImage(markdown, image, articleImageMarkdown(value)))} remove={() => replace(replaceArticleImage(markdown, image, ''))} move={direction => replace(moveArticleImage(markdown, image, direction))} />)}{images.length > 10 && <div className="flex flex-wrap items-center gap-2"><Button type="button" size="sm" disabled={busy || currentPage <= 0} onClick={() => setImagePage(currentPage - 1)}>تصاویر قبلی</Button><span>صفحه {(currentPage + 1).toLocaleString('fa-IR')}</span><Button type="button" size="sm" disabled={busy || (currentPage + 1) * 10 >= images.length} onClick={() => setImagePage(currentPage + 1)}>تصاویر بعدی</Button></div>}<p className="text-xs text-muted-foreground">حذف از متن، فایل کتابخانه را پاک نمی‌کند. برای جابه‌جایی، تصویر باید در یک پاراگراف مستقل باشد.</p></div>}
  </section>;
}
function InlineImageCard({ image, disabled, apply, remove, move }: { image: InlineArticleImage; disabled: boolean; apply: (value: InlineArticleImage) => void; remove: () => void; move: (direction: -1 | 1) => void }) {
  const [alt, setAlt] = useState(image.alt), [title, setTitle] = useState(image.title), [url, setUrl] = useState(image.url), [error, setError] = useState('');
  if (useInputsChanged([image.url, image.alt, image.title])) { setAlt(image.alt); setTitle(image.title); setUrl(image.url); setError(''); }
  return <div data-inline-image className="grid min-w-0 gap-3 rounded-lg border p-3 sm:grid-cols-[100px_1fr]">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={articleImageSource(image.url) || undefined} alt={image.alt} loading="lazy" className="h-24 max-w-full rounded-lg object-contain" />
    <div className="min-w-0 space-y-3"><label className="grid gap-1 text-sm">متن جایگزین (Alt)<Input value={alt} maxLength={300} disabled={disabled} onChange={event => setAlt(event.target.value)} /></label><label className="grid gap-1 text-sm">توضیح زیر تصویر<Input value={title} maxLength={500} disabled={disabled} onChange={event => setTitle(event.target.value)} /></label><label className="grid gap-1 text-sm">آدرس تصویر<Input value={url} dir="ltr" disabled={disabled} onChange={event => setUrl(event.target.value)} /></label>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={disabled} onClick={() => { try { apply({ ...image, url, alt, title }); } catch (reason) { setError(reason instanceof Error ? reason.message : 'آدرس معتبر وارد کنید.'); } }}>اعمال تنظیمات تصویر</Button><Button type="button" size="sm" variant="outline" disabled={disabled || image.block === null} onClick={() => move(-1)}>بالاتر</Button><Button type="button" size="sm" variant="outline" disabled={disabled || image.block === null} onClick={() => move(1)}>پایین‌تر</Button><Button type="button" size="sm" variant="outline" disabled={disabled} onClick={remove}>حذف از متن</Button></div></div>
  </div>;
}
