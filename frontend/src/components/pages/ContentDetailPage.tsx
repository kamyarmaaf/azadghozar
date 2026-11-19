'use client';

import { useEffect, useState } from 'react';
import { useNavigation } from '@/stores/navigation';
import { fetchArticle, fetchVideo, type Article, type EducationalVideo } from '@/lib/content-api';
import { Button } from '@/components/ui/button';
import { MagazineArticleDetail } from '@/components/magazine/MagazineArticleDetail';
import { EducationalVideoDetail } from '@/components/magazine/EducationalVideoDetail';

export function ContentDetailPage({ kind }: { kind: 'videos' | 'articles' }) {
  const { navigateTo, pageData } = useNavigation();
  const slug = kind === 'videos' ? pageData?.videoSlug : pageData?.articleSlug;
  const validSlug = typeof slug === 'string' && slug.length > 0;
  const [content, setContent] = useState<EducationalVideo | Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!validSlug || typeof slug !== 'string') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      (kind === 'videos' ? fetchVideo(slug, controller.signal) : fetchArticle(slug, controller.signal)).then(
        (result) => { if (!controller.signal.aborted) { setContent(result); setError(''); } },
        (reason) => { if (!controller.signal.aborted) { setContent(null); setError(reason instanceof Error ? reason.message : 'محتوا یافت نشد.'); } },
      ).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [kind, slug, validSlug, retry]);

  const isVideo = kind === 'videos';
  const video = isVideo ? content as EducationalVideo | null : null;
  const article = !isVideo ? content as Article | null : null;
  if (validSlug && !loading && article?.slug === slug) {
    return <MagazineArticleDetail key={article.slug} article={article} />;
  }
  if (validSlug && !loading && video?.slug === slug) {
    return <EducationalVideoDetail key={video.slug} video={video} />;
  }

  return (
    <section className="min-h-screen bg-background py-8" dir="rtl">
      <div className="container mx-auto max-w-4xl px-4">
        <button type="button" onClick={() => navigateTo(isVideo ? 'videos' : 'blog')} className="mb-6 text-sm text-muted-foreground">بازگشت به {isVideo ? 'ویدیوها' : 'مجله خودرو'}</button>
        {!validSlug && <p className="py-10 text-sm text-destructive">آدرس محتوا نامعتبر است.</p>}
        {validSlug && loading && <p role="status" className="py-10">در حال دریافت محتوا...</p>}
        {validSlug && error && !loading && <div className="py-10 text-sm text-destructive">{error} <Button variant="outline" className="mr-2" onClick={() => setRetry((value) => value + 1)}>تلاش دوباره</Button></div>}
      </div>
    </section>
  );
}
