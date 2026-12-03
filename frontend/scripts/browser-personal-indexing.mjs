// Local HTTP documents + synthetic SPA APIs. No actual login, SMS or data writes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002', backend = 'http://localhost:8000';
const privateUrls = ['/login?return_to=wallet', '/register?ref=synthetic-referral', '/forgot-password', '/account-type', '/wallet?amount=3000000', '/alerts', '/favorites', '/compare', '/sell', '/smart-id?intent=add', '/dashboard/buyer', '/dashboard/admin/content', '/organization', '/organization/cases', '/cars/4/edit', '/auctions/preview', '/newsletter/unsubscribe?token=synthetic-token', '/%77allet'];
const results = [], http = [], errors = [], metadataRequests = [];
let hold = false, release;
let activePage;
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
const robotTags = html => [...html.matchAll(/<meta\b[^>]*name=["']robots["'][^>]*>/gi)].map(item => item[0]);
const headHasPublicEntity = html => /<link\b[^>]*rel=["']canonical["']|<script\b[^>]*id=["']content-json-ld["']|<meta\b[^>]*(?:property=["']og:|name=["']twitter:)/i.test(html);
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  await step('GET/HEAD personal documents have one noindex and a noindex HTTP header on both local servers', async () => {
    for (const origin of [base, backend]) for (const path of privateUrls) for (const method of ['GET', 'HEAD']) {
      const response = await fetch(origin + path, { method, signal: AbortSignal.timeout(90000), headers: { 'user-agent': 'Twitterbot/1.0' } });
      const html = await response.text(); http.push({ origin, path, method, status: response.status });
      assert.equal(response.status, 200, `${method} ${origin}${path}`);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow', path);
      assert.match(response.headers.get('cache-control') || '', /no-(store|cache)/, path);
      if (method === 'HEAD') assert.equal(html, '');
      else {
        assert.equal(robotTags(html).length, 1, path); assert.match(robotTags(html)[0], /noindex, nofollow/);
        assert(!headHasPublicEntity(html), path);
        const head = html.split('</head>')[0]; assert(!head.includes('synthetic-token') && !head.includes('synthetic-referral'));
      }
      if (path.startsWith('/newsletter')) assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    }
    for (const origin of [base, backend]) {
      for (const path of ['/cars', '/services/inspection', '/pricing', '/auctions/profiles/4']) {
        const response = await fetch(origin + path, { signal: AbortSignal.timeout(60000) });
        const html = await response.text(); http.push({ origin, path, status: response.status });
        assert.equal(response.status, 200); assert(!response.headers.get('x-robots-tag')?.includes('noindex')); assert(robotTags(html).every(tag => !tag.includes('noindex')));
      }
      const response = await fetch(origin + '/robots.txt'); const robots = await response.text();
      assert.equal(response.status, 200);
      assert(robots.includes('Disallow: /api/') && robots.includes('Disallow: /admin/'));
      for (const path of ['/login', '/wallet', '/dashboard', '/smart-id', '/newsletter', '/cars']) assert(!robots.includes('Disallow: ' + path));
    }
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,OPTIONS' };
  const publicPath = '/brands/personal-indexing-synthetic';
  const seo = { title: 'برند عمومی آزمون ایندکس', description: 'شرح عمومی آزمون', canonical: publicPath, robots: 'index, follow', og_title: 'برند عمومی', og_description: 'شرح عمومی', og_image: '/images/logo.png', image_alt: 'نشان آزمون', og_type: 'website', json_ld: [{ '@context': 'https://schema.org', '@type': 'Brand', url: publicPath }] };
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url());
    const reply = (json, status = 200) => route.fulfill({ json, status, headers: cors }).catch(() => {});
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.method() !== 'GET') return reply({ detail: 'Read-only synthetic test' }, 405);
    if (url.pathname.endsWith('/content/seo/')) {
      metadataRequests.push(url.searchParams.get('path'));
      if (hold) { hold = false; await new Promise(resolve => { release = resolve; }); }
      return url.searchParams.get('path') === publicPath ? reply(seo) : reply({ detail: 'Not found' }, 404);
    }
    if (url.pathname.endsWith('/operations/public/')) return reply({ settings: { site_name: 'آزادگذر', newsletter_enabled: false }, banners: [], stats: {} });
    if (/\/(?:brands|listings|businesses)\/[^/]+\/$/.test(url.pathname)) return reply({ detail: 'Synthetic UI record' }, 404);
    return reply({ results: [], count: 0, unread_count: 0, next: null, previous: null });
  });
  const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
  activePage = page;
  const go = path => page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const navigate = path => page.evaluate(path => { document.querySelector('meta[name="robots"]')?.setAttribute('content', 'pending-browser-test'); history.pushState({ ...history.state, azadgozarIndex: (history.state?.azadgozarIndex || 0) + 1 }, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
  async function privateHead() {
    await page.waitForFunction(() => document.querySelector('meta[name="robots"]')?.content === 'noindex, nofollow');
    assert.equal(await page.locator('meta[name="robots"]').count(), 1);
    assert.equal(await page.locator('link[rel="canonical"], #content-json-ld, meta[name="googlebot"], meta[name="bingbot"], meta[property^="og:"], meta[name^="twitter:"]').count(), 0);
  }
  async function publicHead() {
    await page.waitForFunction(title => document.title === title && document.querySelector('meta[name="robots"]')?.content === 'index, follow', seo.title);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), base + publicPath);
    assert.equal(await page.locator('#content-json-ld').count(), 1);
  }
  await step('SPA private pages keep noindex, remove old public/crawler metadata and never query public SEO', async () => {
    await go('/cars'); await page.waitForFunction(() => document.querySelector('meta[name="robots"]')?.content === 'index, follow');
    await navigate(publicPath); await publicHead();
    const before = metadataRequests.length;
    await page.evaluate(() => { for (const name of ['googlebot', 'bingbot']) { const node = document.createElement('meta'); node.name = name; node.content = 'index, follow'; document.head.append(node); } });
    for (const path of ['/login', '/register?ref=synthetic-referral', '/forgot-password', '/account-type', '/smart-id', '/compare', '/newsletter/unsubscribe?token=synthetic-token']) { await navigate(path); await privateHead(); }
    assert.equal(metadataRequests.length, before);
  });
  await step('returning to a public document and Back navigation restore its canonical, graph and index directive', async () => {
    await navigate(publicPath); await publicHead();
    await navigate('/login'); await privateHead();
    await page.goBack(); await publicHead();
  });
  await step('leaving a pending public SEO request for a private page aborts it and cannot restore stale index data', async () => {
    await navigate('/login'); await privateHead(); hold = true;
    const started = page.waitForRequest(request => request.url().includes('/content/seo/'));
    await navigate(publicPath); await started;
    const cancelled = page.waitForEvent('requestfailed', request => request.url().includes('/content/seo/'));
    await navigate('/newsletter/unsubscribe?token=synthetic-token'); await cancelled; await privateHead();
    release?.(); await privateHead();
  });
  await step('legacy hash bookmarks normalize to personal paths and stay noindex after hydration', async () => {
    await go('/#register'); await page.waitForURL(base + '/register'); await privateHead();
    await go('/#newsletter-unsubscribe'); await page.waitForURL(base + '/newsletter/unsubscribe'); await privateHead();
  });
  await step('the current Next and Django bundles both retain noindex after smart-garage and newsletter hydration', async () => {
    for (const origin of [base, backend]) for (const path of ['/smart-id', '/newsletter/unsubscribe?token=synthetic-token']) {
      await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await privateHead();
    }
  });
  await step('no-JavaScript document access and mobile hydration both retain noindex and the newsletter referrer policy', async () => {
    const noJs = await browser.newContext({ javaScriptEnabled: false, userAgent: 'Twitterbot/1.0' });
    const staticPage = await noJs.newPage();
    const response = await staticPage.goto(base + '/wallet', { waitUntil: 'domcontentloaded', timeout: 90000 });
    assert.equal(response.headers()['x-robots-tag'], 'noindex, nofollow'); assert.equal(await staticPage.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow');
    await noJs.close(); await page.setViewportSize({ width: 390, height: 844 });
    const newsletter = await go('/newsletter/unsubscribe?token=synthetic-token');
    assert.equal(newsletter.headers()['referrer-policy'], 'no-referrer');
    await page.getByRole('alert').filter({ hasText: 'لینک لغو عضویت معتبر نیست.' }).waitFor();
    await privateHead();
    assert.equal(await page.locator('meta[name="viewport"]').count(), 1); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/personal-indexing-mobile.png' });
  });
  assert.deepEqual(errors, []); assert(metadataRequests.every(path => path === publicPath));
  await context.close();
} catch (error) {
  if (activePage && !activePage.isClosed()) {
    await activePage.screenshot({ path: 'artifacts/browser-audit/personal-indexing-failure.png', fullPage: true }).catch(() => {});
    console.error(JSON.stringify({ url: activePage.url(), head: await activePage.evaluate(() => ({ title: document.title, robots: [...document.querySelectorAll('meta[name="robots"]')].map(item => item.content) })).catch(() => null), errors }));
  }
  throw error;
} finally {
  release?.(); await writeFile('artifacts/browser-audit/personal-indexing-results.json', JSON.stringify({ scope: 'Local HTTP headers/raw HTML and synthetic SPA navigation only', results, http, metadataRequests, errors }, null, 2));
  await browser.close();
}
