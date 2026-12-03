import { AppShell } from '@/components/AppShell';
import { contentMetadata, readServerSeo } from '@/lib/server-seo';
import { isPrivateSeoPath, isSeoDetailPath, PRIVATE_ROBOTS, serializeJsonLd } from '@/lib/seo';
import type { Metadata } from 'next';
import { connection } from 'next/server';

type Props = { params: Promise<{path: string[]}> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const path = '/' + (await params).path.join('/');
  if (isPrivateSeoPath(path)) return { robots: PRIVATE_ROBOTS, alternates: { canonical: null }, openGraph: null, twitter: null };
  const data = await readServerSeo(path);
  return data ? contentMetadata(data) : isSeoDetailPath(path) ? { robots: 'noindex, nofollow' } : {};
}

export default async function CatchAllPage({ params }: Props) {
  // The exported Django shell is static; standalone content metadata reads
  // request headers and must not become a static fallback at build time.
  if (process.env.NEXT_BUILD_TARGET !== 'django') await connection();
  const data = await readServerSeo('/' + (await params).path.join('/'));
  return <>{data && <script id="content-json-ld" type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data.json_ld) }} />}<AppShell /></>;
}

export function generateStaticParams() {
  return [{ path: ['__spa-fallback__'] }];
}
