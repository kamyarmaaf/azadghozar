import { NextResponse, type NextRequest } from 'next/server';
import { publicDocumentStatus, unavailableDocumentHtml } from './lib/public-document-status';
import { isPrivateSeoPath, PRIVATE_ROBOTS } from './lib/seo';

// Check before rendering starts: a streamed notFound() may otherwise return HTTP 200.
export async function proxy(request: NextRequest) {
  if (!['GET', 'HEAD'].includes(request.method) || process.env.NEXT_BUILD_TARGET === 'django') return NextResponse.next();
  if (isPrivateSeoPath(request.nextUrl.pathname)) {
    const headers: Record<string, string> = { 'X-Robots-Tag': PRIVATE_ROBOTS, 'Cache-Control': 'private, no-store' };
    if (/^\/newsletter\/unsubscribe\/?$/.test(request.nextUrl.pathname)) headers['Referrer-Policy'] = 'no-referrer';
    return NextResponse.next({ headers });
  }
  const status = await publicDocumentStatus(request.nextUrl.pathname, request.nextUrl.origin);
  if (status === 'skip') return NextResponse.next();
  if (status === 'available') return NextResponse.next({ headers: { 'Cache-Control': 'no-store' } });
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (status === 'missing') {
    const destination = request.nextUrl.clone(); destination.pathname = '/resource-not-found'; destination.search = '';
    return NextResponse.rewrite(destination, { headers });
  }
  return new NextResponse(request.method === 'HEAD' ? null : unavailableDocumentHtml(), {
    status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '30', 'X-Content-Type-Options': 'nosniff' },
  });
}

export const config = {
  // All document routes share the policy, including encoded/legacy private paths.
  // Keep static assets and API requests out of this document-only preflight.
  matcher: ['/((?!_next(?:/|$)|api(?:/|$)|images(?:/|$)|fonts(?:/|$)|media(?:/|$)|static(?:/|$)|favicon\\.ico$|logo\\.(?:png|svg)$|robots\\.txt$|sitemap(?:-[^/]+)?\\.xml$).*)'],
};
