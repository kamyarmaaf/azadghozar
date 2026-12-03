'use client';
import ReactMarkdown from 'react-markdown';
import { resolveMediaUrl } from '@/lib/api';
import { safeArticleImageUrl } from '@/lib/article-image-url';

export function articleImageSource(value: string) {
  const url = safeArticleImageUrl(value);
  return url.startsWith('/media/') ? resolveMediaUrl(url) : url;
}
export function ArticleMarkdown({ children }: { children: string }) {
  return <div className="article-prose min-w-0 break-words leading-8 text-muted-foreground [&_a]:text-brand [&_a]:underline [&_h2]:mb-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-foreground [&_h3]:my-4 [&_h3]:font-bold [&_h3]:text-foreground [&_h4]:my-3 [&_h4]:font-bold [&_li]:ms-5 [&_ol]:mb-4 [&_ol]:list-decimal [&_p]:mb-4 [&_p]:whitespace-pre-line [&_strong]:text-foreground [&_ul]:mb-4 [&_ul]:list-disc [&_blockquote]:border-r-4 [&_blockquote]:pr-4 [&_pre]:overflow-auto">
    <ReactMarkdown components={{ img: ({ src, alt, title }) => {
      const url = typeof src === 'string' ? articleImageSource(src) : '';
      return url ? <span className="my-6 block text-center">
        {/* Dynamic Markdown images have varying intrinsic dimensions. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt || ''} title={title} loading="lazy" decoding="async" className="mx-auto h-auto max-h-[700px] max-w-full rounded-xl object-contain" />
        {title && <span className="mt-2 block text-sm text-muted-foreground">{title}</span>}
      </span> : <span>{alt}</span>;
    } }}>{children}</ReactMarkdown>
  </div>;
}
