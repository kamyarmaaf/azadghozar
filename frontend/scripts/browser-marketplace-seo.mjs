// Tests ContentSeoHead in the real SPA with isolated synthetic metadata.
// No login, real record writes, bids, view counters or notifications are used.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const specs = [
  ['/cars/888881', 'آگهی خودروی آزمون', 'Car'],
  ['/galleries/seo-synthetic-gallery', 'نمایشگاه آزمون سئو', 'AutoDealer'],
  ['/agencies/seo-synthetic-agency', 'نمایندگی آزمون سئو', 'AutoDealer'],
  ['/brands/seo-synthetic-brand', 'برند آزمون سئو', 'Brand'],
  ['/auctions/888885', 'مزایده آزمون سئو؛ پایان‌یافته', 'Event'],
];
const data = new Map(specs.map(([path, title, type]) => [path, { title, description: `توضیحات عمومی ${title}`, canonical: path, robots: 'index, follow', og_title: title, og_description: `اشتراک‌گذاری ${title}`, og_image: '/images/car-1.jpg', image_alt: 'تصویر اختصاصی ' + title, og_type: 'website', json_ld: [{ '@context': 'https://schema.org', '@type': type, '@id': path + '#entity', url: path, name: title }, { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'خانه', item: '/' }] }] }]));
data.set('/agencies/seo-synthetic-alias', { ...data.get(specs[2][0]), canonical: '/agencies/seo-synthetic-alias' });
const results = [], requests = [], errors = [];
let holdPath = '', started, release, malformedPath = '';
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,OPTIONS' };
const reply = (route, json, status = 200) => route.fulfill({ status, json, headers: { ...cors, 'cache-control': 'no-store' } }).catch(() => {});
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url());
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  if (request.method() !== 'GET') return reply(route, { detail: 'Synthetic read-only browser test' }, 405);
  if (url.pathname.endsWith('/content/seo/')) {
    const path = url.searchParams.get('path'); requests.push(path);
    if (path === malformedPath) return reply(route, { results: [] });
    const body = data.get(path);
    if (!body) return reply(route, { detail: 'Not found' }, 404);
    if (path === holdPath) { holdPath = ''; started(); await new Promise(resolve => { release = resolve; }); }
    return reply(route, body);
  }
  if (url.pathname.endsWith('/operations/public/')) return reply(route, { settings: { site_name: 'آزمون سئو', newsletter_enabled: false }, banners: [], stats: {} });
  // Detail UIs deliberately receive 404; these checks exercise metadata, not real public data.
  if (/\/(listings|brands|auctions|businesses)\/[^/]+\/$/.test(url.pathname)) return reply(route, { detail: 'رکورد رابط کاربری در این آزمون ساختگی است.' }, 404);
  return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push({ path: new URL(page.url()).pathname, message: error.message, stack: error.stack }));
async function go(path) { await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 90000 }); }
async function navigate(path) {
  await page.evaluate(path => { history.pushState({ ...history.state, azadgozarIndex: (history.state?.azadgozarIndex || 0) + 1 }, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
}
async function inspect(expected) {
  await page.waitForFunction(title => document.title === title, expected.title);
  const actual = await page.evaluate(() => ({
    titleCount: document.querySelectorAll('title').length,
    canonical: [...document.querySelectorAll('link[rel="canonical"]')].map(item => item.href),
    descriptions: [...document.querySelectorAll('meta[name="description"]')].map(item => item.content),
    robots: [...document.querySelectorAll('meta[name="robots"]')].map(item => item.content),
    og: document.querySelector('meta[property="og:title"]')?.content,
    twitter: document.querySelector('meta[name="twitter:image:alt"]')?.content,
    scripts: [...document.querySelectorAll('#content-json-ld')].map(item => item.textContent),
  }));
  assert.equal(actual.titleCount, 1); assert.deepEqual(actual.canonical, [new URL(expected.canonical, base).href]); assert.deepEqual(actual.descriptions, [expected.description]);
  assert.deepEqual(actual.robots, ['index, follow']); assert.equal(actual.og, expected.og_title); assert.equal(actual.twitter, expected.image_alt); assert.equal(actual.scripts.length, 1);
  const graph = JSON.parse(actual.scripts[0]); assert.equal(graph[0]['@type'], expected.json_ld[0]['@type']); assert.equal(graph[0].url, new URL(expected.json_ld[0].url, base).href);
}
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await step('all five detail types receive unique title, description, canonical, OG, Twitter and JSON-LD', async () => {
    // Synthetic IDs do not exist in the real database. Exercise the native-history
    // metadata component here; real document statuses have their own HTTP checks.
    await go('/login');
    for (const [path] of specs) { await navigate(path + '?utm_source=synthetic'); await inspect(data.get(path)); }
  });
  await step('SPA navigation and Back replace metadata without leaving the previous entity', async () => {
    await navigate(specs[0][0]); await inspect(data.get(specs[0][0])); await navigate(specs[3][0]); await inspect(data.get(specs[3][0]));
    await page.goBack(); await inspect(data.get(specs[0][0]));
    await navigate('/brands'); await page.waitForFunction(() => !document.querySelector('#content-json-ld')); assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
  });
  await step('an obsolete metadata response is aborted and cannot overwrite a new page', async () => {
    holdPath = specs[0][0]; const pending = new Promise(resolve => { started = resolve; }); await navigate(specs[0][0]); await pending;
    assert.equal(await page.locator('#content-json-ld').count(), 0);
    const cancelled = page.waitForEvent('requestfailed', request => request.url().includes('/content/seo/') && new URL(request.url()).searchParams.get('path') === specs[0][0]);
    await navigate(specs[1][0]); await cancelled; await inspect(data.get(specs[1][0])); release();
    await inspect(data.get(specs[1][0]));
  });
  await step('unavailable and malformed metadata remove canonical and graphs and become noindex', async () => {
    await navigate('/cars/888899'); await page.waitForFunction(() => document.title === 'صفحه در دسترس نیست | آزادگذر');
    assert.equal(await page.locator('#content-json-ld').count(), 0); assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow');
    malformedPath = specs[3][0]; await navigate(specs[3][0]); await page.waitForFunction(() => document.title === 'صفحه در دسترس نیست | آزادگذر');
    assert.equal(await page.locator('#content-json-ld').count(), 0); malformedPath = '';
  });
  await step('private preview and editing routes never fetch public metadata', async () => {
    const before = requests.length; await navigate('/auctions/preview'); await page.waitForFunction(() => document.querySelector('meta[name="robots"]')?.content === 'noindex, nofollow');
    assert.equal(requests.length, before); assert.equal(await page.locator('#content-json-ld').count(), 0);
    await navigate('/cars/888881/edit'); await page.waitForFunction(() => document.querySelector('meta[name="robots"]')?.content === 'noindex, nofollow'); assert.equal(requests.length, before);
  });
  await step('legacy agency URLs use the canonical agencies route', async () => {
    await navigate('/dealerships/seo-synthetic-alias'); await inspect(data.get('/agencies/seo-synthetic-alias'));
  });
  await step('special characters remain inert text in metadata and JSON-LD', async () => {
    const malicious = 'عنوان </script><img src=x onerror="window.__seoInjected=true">';
    const original = data.get(specs[0][0]); data.set(specs[0][0], { ...original, title: malicious, og_title: malicious, json_ld: [{ ...original.json_ld[0], name: malicious }] });
    await navigate(specs[0][0]); await inspect(data.get(specs[0][0]));
    assert.equal(await page.locator('img[src="x"]').count(), 0); assert.equal(await page.evaluate(() => Boolean(window.__seoInjected)), false);
    assert(!(await page.locator('#content-json-ld').textContent()).includes('<')); data.set(specs[0][0], original);
  });
  await step('mobile navigation retains one viewport tag and the correct metadata', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await navigate(specs[4][0]); await inspect(data.get(specs[4][0]));
    assert.equal(await page.locator('meta[name="viewport"]').count(), 1);
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/marketplace-seo-failure.png', fullPage: true }).catch(() => {}); console.error(JSON.stringify(errors)); throw error;
} finally {
  release?.(); await writeFile('artifacts/browser-audit/marketplace-seo-results.json', JSON.stringify({ scope: 'Synthetic client head integration only; Next server metadata and Django HTML have separate tests', results, requests, errors }, null, 2)); await browser.close();
}
