'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Calendar, CheckCircle2, ChevronLeft, Clock, Eye, List, Play, ThumbsUp, Truck, User } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { ShareContentButton } from '@/components/magazine/ShareContentButton';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Separator } from '@/components/ui/separator';
import {
  contentDate, contentImageUrl, fetchContentPage, type EducationalVideo, type EducationalVideoSummary,
} from '@/lib/content-api';
import { toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';

const relatedLimit = 6;
const services = [
  { page: 'inspection', title: 'درخواست بازرسی خودرو', icon: CheckCircle2 },
  { page: 'consultation', title: 'مشاوره تخصصی رایگان', icon: ThumbsUp },
  { page: 'transportation', title: 'حمل و نقل خودرو', icon: Truck },
] as const;

export function EducationalVideoDetail({ video }: { video: EducationalVideo }) {
  const { navigateTo } = useNavigation();
  const player = useRef<HTMLVideoElement>(null);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const [related, setRelated] = useState<EducationalVideoSummary[]>([]);
  const content = video.content.trim() || video.description.trim();
  const duration = video.duration ? toPersianNumber(video.duration) : '';
  const chapters = content.split('\n').flatMap((line, index) => {
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    return heading ? [{ id: `video-section-${index + 1}`, title: heading[1] }] : [];
  });

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const query = { pageSize: relatedLimit + 1 };

    async function loadRelated() {
      let matches: EducationalVideoSummary[] = [];
      if (video.category && video.category !== 'all') {
        const page = await fetchContentPage<EducationalVideoSummary>('videos', { ...query, category: video.category }, options)
          .catch(() => null);
        if (options.signal.aborted) return;
        matches = page?.results.filter((item) => item.id !== video.id).slice(0, relatedLimit) ?? [];
        setRelated(matches);
      }
      if (matches.length >= relatedLimit || options.signal.aborted) return;

      const page = await fetchContentPage<EducationalVideoSummary>('videos', query, options).catch(() => null);
      if (!page || options.signal.aborted) return;
      const seen = new Set([video.id, ...matches.map((item) => item.id)]);
      const others = page.results.filter((item) => !seen.has(item.id));
      setRelated([...matches, ...others].slice(0, relatedLimit));
    }

    void loadRelated();
    return () => controller.abort();
  }, [video.category, video.id]);

  function playVideo() {
    const element = player.current;
    if (!element) return;
    if (element.error) element.load();
    void element.play().catch(() => setPlaybackError(true));
  }

  return (
    <section dir="rtl" className="min-h-screen bg-[#F7F5F0]">
      <div className="mx-auto max-w-[84rem] px-4 py-6 sm:px-6 md:px-8 xl:px-10">
        <Breadcrumb aria-label="مسیر صفحه" className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem><BreadcrumbLink asChild><button type="button" onClick={() => navigateTo('home')}>خانه</button></BreadcrumbLink></BreadcrumbItem>
            <BreadcrumbSeparator><ChevronLeft /></BreadcrumbSeparator>
            <BreadcrumbItem><BreadcrumbLink asChild><button type="button" onClick={() => navigateTo('videos')}>ویدیوها</button></BreadcrumbLink></BreadcrumbItem>
            <BreadcrumbSeparator><ChevronLeft /></BreadcrumbSeparator>
            <BreadcrumbItem><BreadcrumbPage className="line-clamp-1 max-w-[200px]">{video.title}</BreadcrumbPage></BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <Button variant="ghost" className="-mr-2 mb-6" onClick={() => navigateTo('videos')}>
          <ArrowRight className="size-4" />
          بازگشت به ویدیوها
        </Button>

        <div className="grid gap-6 lg:grid-cols-3">
          <article className="min-w-0 space-y-6 lg:col-span-2">
            <div className="relative aspect-video overflow-hidden rounded-2xl bg-brand shadow-premium">
              {video.video_url ? (
                <video
                  ref={player}
                  src={contentImageUrl(video.video_url)}
                  poster={video.thumbnail_url ? contentImageUrl(video.thumbnail_url) : undefined}
                  controls={hasPlayed || playbackError}
                  preload="none"
                  playsInline
                  aria-label={video.title}
                  className="size-full bg-black object-contain"
                  onPlay={() => { setHasPlayed(true); setPlaybackError(false); }}
                  onError={() => setPlaybackError(true)}
                />
              ) : video.thumbnail_url && (
                <OptimizedImage src={contentImageUrl(video.thumbnail_url)} alt={video.image_alt || video.title} fill sizes="(max-width: 1023px) 100vw, 65vw" className="object-cover" />
              )}
              {video.video_url && !hasPlayed && !playbackError && (
                <>
                  <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-black/30" />
                  <button
                    type="button"
                    aria-label="پخش ویدیو"
                    className="absolute inset-0 grid place-items-center rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white [&:hover>span]:scale-105"
                    onClick={playVideo}
                  >
                    <span className="grid size-16 place-items-center rounded-full bg-white/95 text-brand shadow-2xl motion-safe:transition-transform md:size-24">
                      <Play className="size-8 md:size-12" fill="currentColor" />
                    </span>
                  </button>
                  {duration && <Badge dir="ltr" className="pointer-events-none absolute bottom-3 left-3 border-0 bg-black/70 text-white">{duration}</Badge>}
                </>
              )}
              {!video.video_url && (
                <p className="absolute inset-0 grid place-items-center bg-black/65 p-4 text-center text-sm text-white">فایل این ویدیو در دسترس نیست.</p>
              )}
            </div>
            {playbackError && (
              <div className="flex flex-wrap items-center gap-3">
                <p role="status" className="text-sm text-destructive">پخش ویدیو ممکن نشد.</p>
                <Button variant="outline" size="sm" onClick={playVideo}>تلاش دوباره</Button>
              </div>
            )}

            <div>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <h1 className="text-xl font-bold leading-9 md:text-2xl">{video.title}</h1>
                {video.category_label && <Badge className="border-brand/20 bg-brand/10 text-brand">{video.category_label}</Badge>}
              </div>
              {video.description && <p className="mb-4 whitespace-pre-line text-sm leading-7 text-muted-foreground">{video.description}</p>}
              <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                {video.author && <span className="flex items-center gap-1.5"><User className="size-4" />{video.author}</span>}
                {video.published_at && <time dateTime={video.published_at} className="flex items-center gap-1.5"><Calendar className="size-4" />{contentDate(video.published_at)}</time>}
                <span className="flex items-center gap-1.5"><Eye className="size-4" />{toPersianNumber(video.view_count)} بازدید</span>
                {duration && <span className="flex items-center gap-1.5"><Clock className="size-4" /><bdi dir="ltr">{duration}</bdi></span>}
              </div>
            </div>

            <Separator />
            <ShareContentButton title={video.title} copiedMessage="پیوند ویدیو کپی شد." />
            <Separator />

            <section aria-labelledby="video-content">
              <h2 id="video-content" className="mb-6 flex items-center gap-2 text-lg font-bold">
                <List className="size-5 text-gold-dark" /> محتوای ویدیو
              </h2>
              {content ? (
                <div className="break-words leading-8 text-muted-foreground [&_a]:text-brand [&_a]:underline [&_h2]:mb-4 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-foreground [&_h3]:my-4 [&_h3]:font-bold [&_li]:ms-5 [&_ol]:mb-4 [&_ol]:list-decimal [&_p]:mb-4 [&_p]:whitespace-pre-line [&_ul]:mb-4 [&_ul]:list-disc">
                  <ReactMarkdown components={{
                    h2: ({ node, children }) => <h2 id={`video-section-${node?.position?.start.line}`} className="scroll-mt-28">{children}</h2>,
                  }}>{content}</ReactMarkdown>
                </div>
              ) : <p className="text-sm text-muted-foreground">متنی برای این ویدیو منتشر نشده است.</p>}
            </section>

            <Separator />
            <Card className="border-[#E7E3DC] bg-warm-gray p-6 text-center md:p-8">
              <div>
                <h2 className="mb-2 text-xl font-bold">به دنبال خودروی ایده‌آل خود هستید؟</h2>
                <p className="mb-4 text-sm text-muted-foreground">آگهی‌های خودروهای وارداتی را در آزادگذر ببینید.</p>
                <div className="flex flex-wrap justify-center gap-3">
                  <Button className="bg-brand text-white hover:bg-brand/90" onClick={() => navigateTo('buy')}>مشاهده خودروها <ArrowLeft className="size-4" /></Button>
                  <Button variant="outline" onClick={() => navigateTo('consultation')}>مشاوره رایگان</Button>
                </div>
              </div>
            </Card>
          </article>

          <aside className="min-w-0 space-y-6" aria-label="مطالب و خدمات مرتبط با ویدیو">
            {chapters.length > 0 && (
              <Card className="gap-0 overflow-hidden p-0">
                <h2 className="flex items-center gap-2 border-b p-4 font-bold"><List className="size-4 text-gold-dark" /> بخش‌های متن ویدیو</h2>
                <Accordion type="single" collapsible>
                  <AccordionItem value="chapters">
                    <AccordionTrigger className="px-4 py-3 text-sm">{toPersianNumber(chapters.length)} بخش</AccordionTrigger>
                    <AccordionContent className="pb-0">
                      {chapters.map((chapter, index) => (
                        <button key={chapter.id} type="button" onClick={() => document.getElementById(chapter.id)?.scrollIntoView()} className="flex w-full items-center gap-3 px-4 py-3 text-start text-sm hover:bg-muted">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand/10 font-bold text-brand">{toPersianNumber(index + 1)}</span>
                          <span>{chapter.title}</span>
                        </button>
                      ))}
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </Card>
            )}

            {related.length > 0 && (
              <Card className="gap-0 overflow-hidden p-0">
                <h2 className="border-b p-4 font-bold">ویدیوهای مرتبط</h2>
                <div className="max-h-[600px] divide-y overflow-y-auto">
                  {related.map((item) => (
                    <button key={item.id} type="button" onClick={() => navigateTo('video-detail', { videoSlug: item.slug })} className="flex w-full gap-3 p-3 text-start hover:bg-muted/50">
                      <span className="relative block h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-brand">
                        {item.thumbnail_url && <OptimizedImage src={contentImageUrl(item.thumbnail_url)} alt={item.image_alt || item.title} fill sizes="112px" className="object-cover" />}
                        <span className="absolute inset-0 grid place-items-center bg-black/25 text-white"><Play className="size-4" fill="currentColor" /></span>
                        {item.duration && <Badge dir="ltr" className="absolute bottom-1 left-1 border-0 bg-black/70 px-1 py-0 text-[10px] text-white">{toPersianNumber(item.duration)}</Badge>}
                      </span>
                      <span className="min-w-0 flex-1 py-0.5">
                        <span className="mb-1 line-clamp-2 text-sm font-medium leading-5">{item.title}</span>
                        <span className="flex items-center gap-2 text-xs text-muted-foreground"><Eye className="size-3" />{toPersianNumber(item.view_count)} بازدید</span>
                      </span>
                    </button>
                  ))}
                </div>
              </Card>
            )}

            <Card className="gap-3 p-4">
              <h2 className="font-bold">خدمات مرتبط</h2>
              {services.map(({ page, title, icon: Icon }) => (
                <Button key={page} variant="outline" className="justify-start" onClick={() => navigateTo(page)}>
                  <Icon className="size-4 text-brand" />{title}
                </Button>
              ))}
            </Card>
          </aside>
        </div>
      </div>
    </section>
  );
}
