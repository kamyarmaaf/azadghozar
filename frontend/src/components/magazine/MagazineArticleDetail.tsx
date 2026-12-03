'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Calendar, ChevronLeft, Clock, Eye, User } from 'lucide-react';
import { ArticleMarkdown } from './ArticleMarkdown';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { ShareContentButton } from '@/components/magazine/ShareContentButton';
import { contentDate, contentImageUrl, fetchContentPage, type Article, type ArticleSummary } from '@/lib/content-api';
import { toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';

export function MagazineArticleDetail({ article }: { article: Article }) {
  const { navigateTo, goBack } = useNavigation();
  const [related, setRelated] = useState<ArticleSummary[]>([]);

  useEffect(() => {
    if (!article.category) return;
    const controller = new AbortController();
    void fetchContentPage<ArticleSummary>(
      'articles',
      { category: article.category, pageSize: 4 },
      { signal: controller.signal },
    ).then(({ results }) => {
      if (!controller.signal.aborted) {
        setRelated(results.filter((item) => item.id !== article.id).slice(0, 3));
      }
    }).catch(() => {
      // Related articles are optional and load separately from the article.
    });
    return () => controller.abort();
  }, [article.category, article.id]);

  return (
    <section dir="rtl" className="min-h-screen bg-[#F6F4EF]">
      <div className="mx-auto max-w-4xl px-4 py-6">
        <Breadcrumb aria-label="مسیر صفحه" className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild><button type="button" onClick={() => navigateTo('home')}>خانه</button></BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator><ChevronLeft /></BreadcrumbSeparator>
            <BreadcrumbItem>
              <BreadcrumbLink asChild><button type="button" onClick={() => navigateTo('blog')}>وبلاگ</button></BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator><ChevronLeft /></BreadcrumbSeparator>
            <BreadcrumbItem><BreadcrumbPage>{article.title}</BreadcrumbPage></BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <Button variant="ghost" className="-mr-2 mb-6 gap-1" onClick={goBack}>
          <ArrowRight className="size-4" />
          بازگشت
        </Button>

        <article>
          <header className="relative mb-8 flex min-h-64 items-end overflow-hidden rounded-2xl bg-brand shadow-premium sm:aspect-video">
            {article.cover_image_url && (
              <>
                <OptimizedImage
                  src={contentImageUrl(article.cover_image_url)}
                  alt={article.image_alt || article.title}
                  fill
                  sizes="(max-width: 896px) calc(100vw - 32px), 864px"
                  className="object-cover"
                  loading="eager"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
              </>
            )}
            <div className="relative p-4 sm:p-6">
              {article.category_label && <Badge variant="secondary" className="mb-3">{article.category_label}</Badge>}
              <h1 className="text-2xl font-bold leading-relaxed text-white md:text-3xl">{article.title}</h1>
            </div>
          </header>

          <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3 border-b pb-6 text-sm text-muted-foreground">
            {article.author && <span className="flex items-center gap-1.5"><User className="size-4" />{article.author}</span>}
            {article.published_at && <time dateTime={article.published_at} className="flex items-center gap-1.5"><Calendar className="size-4" />{contentDate(article.published_at)}</time>}
            {article.read_time && <span className="flex items-center gap-1.5"><Clock className="size-4" />{toPersianNumber(article.read_time)}</span>}
            <span className="flex items-center gap-1.5"><Eye className="size-4" />{toPersianNumber(article.view_count)} بازدید</span>
          </div>

          <div className="mb-12 break-words leading-8 text-muted-foreground [&_a]:text-brand [&_a]:underline [&_h2]:mb-4 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-foreground [&_h3]:my-4 [&_h3]:font-bold [&_h3]:text-foreground [&_li]:ms-5 [&_ol]:mb-4 [&_ol]:list-decimal [&_p]:mb-4 [&_p]:whitespace-pre-line [&_strong]:text-foreground [&_ul]:mb-4 [&_ul]:list-disc">
            <ArticleMarkdown>{article.content.trim() || article.summary}</ArticleMarkdown>
          </div>
        </article>

        <div className="mb-12 border-b pb-8">
          <ShareContentButton title={article.title} copiedMessage="پیوند مقاله کپی شد." />
        </div>

        {related.length > 0 && (
          <section aria-labelledby="related-articles" className="mb-12">
            <h2 id="related-articles" className="mb-6 text-xl font-bold">مقالات مرتبط</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {related.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo('article-detail', { articleSlug: item.slug })}
                  className="group overflow-hidden rounded-xl border bg-card text-start motion-safe:transition-shadow hover:shadow-premium"
                >
                  <div className="relative aspect-[16/10] bg-muted">
                    {item.cover_image_url && (
                      <OptimizedImage src={contentImageUrl(item.cover_image_url)} alt={item.image_alt || item.title} fill sizes="(min-width: 640px) 288px, 100vw" className="object-cover" />
                    )}
                  </div>
                  <div className="space-y-2 p-4">
                    <h3 className="line-clamp-2 text-sm font-bold leading-6 group-hover:text-gold-dark">{item.title}</h3>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{toPersianNumber(item.read_time)}</span>
                      <span>{contentDate(item.published_at)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        <Card className="mb-8 border-border-light bg-[#F2EFE9] p-6 text-center md:p-8">
          <div>
            <h2 className="mb-2 text-xl font-bold">به دنبال خودروی ایده‌آل خود هستید؟</h2>
            <p className="mb-4 text-sm text-muted-foreground">آگهی‌های خودروهای وارداتی را در آزادگذر ببینید.</p>
            <Button className="bg-brand text-white hover:bg-brand/90" onClick={() => navigateTo('buy')}>
              مشاهده خودروها
              <ArrowLeft className="size-4" />
            </Button>
          </div>
        </Card>
      </div>
    </section>
  );
}
