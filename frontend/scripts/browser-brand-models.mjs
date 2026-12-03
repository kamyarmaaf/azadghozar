// Read-only synthetic catalog with 129 models; no real records are modified.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.BROWSER_BASE_URL || 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const brands = [
  { id: 1, slug: 'many-models', name: 'Many Models', name_fa: 'برند آزمایشی', listing_count: 0, country: '', logo_url: '', banner_url: '' },
  { id: 2, slug: 'few-models', name: 'Few Models', name_fa: 'برند دوم', listing_count: 0, country: '', logo_url: '', banner_url: '' },
];
const models = brands.flatMap(brand => Array.from({ length: brand.id === 1 ? 129 : 3 }, (_, index) => ({
  id: brand.id * 1000 + index + 1, brand: brand.id, brand_slug: brand.slug, brand_name: brand.name,
  name: `Model ${index + 1}`, name_fa: brand.id === 1 ? index === 126 ? 'مدل دور ۱۲۷' : `مدل آزمایشی ${String(index + 1).padStart(3, '0')}` : `مدل دوم ${index + 1}`, slug: `model-${index + 1}`, body_type: '',
})));
const results = [], requests = [], writes = [], errors = [];
let failRead = 0, holdRead = false, release;
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,OPTIONS', 'cache-control': 'no-store' };
const send = (route, json, status = 200) => route.fulfill({ status, json, headers: cors }).catch(() => {});
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname;
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, query: url.search });
  if (request.method() !== 'GET') { writes.push(path); return send(route, {}, 405); }
  if (path.endsWith('/catalog/models/')) {
    if (failRead) { const status = failRead; failRead = 0; return send(route, { detail: status === 404 ? 'Invalid page.' : 'خطای آزمایشی دریافت مدل‌ها' }, status); }
    const brand = url.searchParams.get('brand'), q = (url.searchParams.get('q') || '').trim(), page = Number(url.searchParams.get('page') || 1), size = Number(url.searchParams.get('page_size'));
    assert.equal(size, 25);
    const rows = models.filter(model => model.brand_slug === brand && (!q || model.name_fa.includes(q) || model.name.includes(q)));
    const offset = (page - 1) * size;
    if (offset >= rows.length && page > 1) return send(route, {}, 404);
    const data = { count: rows.length, results: rows.slice(offset, offset + size), next: offset + size < rows.length ? '?page=' + (page + 1) : null, previous: page > 1 ? '?page=' + (page - 1) : null };
    if (holdRead) { holdRead = false; await new Promise(resolve => { release = resolve; }); }
    return send(route, data);
  }
  const brand = brands.find(brand => path.endsWith(`/catalog/brands/${brand.slug}/`));
  if (brand) return send(route, brand);
  if (path.endsWith('/catalog/brands/')) return send(route, { results: brands, count: brands.length, next: null, previous: null });
  if (path.endsWith('/operations/public/')) return send(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, stats: {}, banners: [] });
  return send(route, { results: [], count: 0, next: null, previous: null });
});
const page = await context.newPage(); page.setDefaultTimeout(45000);
page.on('pageerror', error => errors.push(error.message));
const section = () => page.getByRole('region', { name: 'مدل‌های برند آزمایشی', exact: true });
const modelButtons = () => section().getByRole('button').filter({ hasText: /^مدل / });
const search = () => section().getByRole('textbox', { name: 'جست‌وجو در مدل‌های برند', exact: true });
const pager = () => section().getByRole('navigation', { name: 'صفحه‌بندی مدل‌های برند', exact: true });
const next = () => pager().getByRole('button', { name: 'بعدی', exact: true });
const modelName = n => n === 127 ? 'مدل دور ۱۲۷' : `مدل آزمایشی ${String(n).padStart(3, '0')}`;
const visibleModel = n => section().getByRole('button', { name: modelName(n), exact: true }).waitFor();
const reads = () => requests.filter(item => item.path.endsWith('/catalog/models/'));
const unrelated = () => requests.filter(item => /\/(catalog\/brands\/many-models|catalog\/listings)\/$/.test(item.path)).length;
async function navigate(path) { await page.evaluate(path => { history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, path); }
async function step(name, work) { await work(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  // Start on a static page, then use SPA navigation so no real server preflight is needed.
  await page.goto(base + '/privacy', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByRole('heading', { name: /حریم خصوصی/ }).first().waitFor();
  await navigate('/brands/many-models');
  await step('129-model brand loads just 25 models without prefetching later pages', async () => {
    await visibleModel(1); assert.equal(await modelButtons().count(), 25); assert.equal(reads().length, 1);
    assert.equal(new URLSearchParams(reads()[0].query).get('brand'), 'many-models');
  });
  await step('all later pages including model 127 work; rows replace rather than accumulate', async () => {
    for (let number = 2; number <= 6; number += 1) {
      await next().click(); await visibleModel((number - 1) * 25 + 1);
      assert.equal(await modelButtons().count(), number === 6 ? 4 : 25);
      assert.equal(await section().getByRole('button', { name: modelName(1), exact: true }).count(), 0);
    }
    await visibleModel(127); assert.equal(await next().isDisabled(), true);
    await pager().getByRole('button', { name: 'قبلی', exact: true }).click(); await visibleModel(101);
  });
  await step('server search finds a model beyond the original 100 and resets to page one', async () => {
    await search().fill('دور'); await visibleModel(127); assert.equal(await modelButtons().count(), 1);
    const params = new URLSearchParams(reads().at(-1).query); assert.equal(params.get('q'), 'دور'); assert.equal(params.get('page'), '1');
    await search().fill('مدل ناموجود'); await section().getByText('مدلی با این جست‌وجو پیدا نشد.', { exact: true }).waitFor();
    await section().getByRole('button', { name: 'پاک‌کردن جست‌وجو', exact: true }).click(); await visibleModel(1);
  });
  await step('failed page has local retry and preserves the brand and listing preview', async () => {
    const count = unrelated(); failRead = 503;
    await next().click(); await section().getByRole('alert').waitFor();
    await page.getByRole('heading', { name: 'خودروهای فعال برند آزمایشی', exact: true }).waitFor();
    assert.equal(await section().getByText('هنوز مدلی در کاتالوگ این برند ثبت نشده است.', { exact: true }).count(), 0);
    await section().getByRole('button', { name: 'تلاش دوباره برای دریافت مدل‌ها', exact: true }).click();
    await visibleModel(26); assert.equal(new URLSearchParams(reads().at(-1).query).get('page'), '2'); assert.equal(unrelated(), count);
  });
  await step('a page that disappeared recovers to page one', async () => {
    failRead = 404; await next().click(); await visibleModel(1); assert.equal(await modelButtons().count(), 25);
    assert.equal(new URLSearchParams(reads().at(-1).query).get('page'), '1');
  });
  await step('rapid search aborts the obsolete request and cannot show its late results', async () => {
    holdRead = true;
    const started = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/catalog/models/') && new URL(request.url()).searchParams.get('q') === '001');
    await search().fill('001'); await started;
    const cancelled = page.waitForEvent('requestfailed', request => new URL(request.url()).searchParams.get('q') === '001');
    await search().fill('002'); await cancelled; await visibleModel(2); release();
    assert.equal(await modelButtons().count(), 1); assert.equal(await section().getByRole('button', { name: modelName(1), exact: true }).count(), 0);
  });
  await step('a later model opens the vehicle search with the correct brand and model', async () => {
    await search().fill('دور'); await visibleModel(127);
    await section().getByRole('button', { name: modelName(127), exact: true }).click();
    await page.waitForURL(url => url.pathname === '/cars' && url.searchParams.get('q') === modelName(127));
    assert.equal(new URL(page.url()).searchParams.get('brand'), 'برند آزمایشی');
  });
  await step('brand changes cancel pending models and start the new brand at page one', async () => {
    await navigate('/brands/many-models'); await visibleModel(1); holdRead = true;
    const started = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/catalog/models/') && new URL(request.url()).searchParams.get('page') === '2');
    await next().click(); await started;
    const cancelled = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname.endsWith('/catalog/models/'));
    await navigate('/brands/few-models'); await cancelled; release();
    const other = page.getByRole('region', { name: 'مدل‌های برند دوم', exact: true });
    await other.getByRole('button', { name: 'مدل دوم 1', exact: true }).waitFor();
    const params = new URLSearchParams(reads().at(-1).query); assert.equal(params.get('brand'), 'few-models'); assert.equal(params.get('page'), '1'); assert.equal(params.get('q'), null);
    assert.equal(await section().count(), 0);
  });
  await step('model search, chips and pagination fit mobile', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await navigate('/brands/many-models'); await visibleModel(1); await next().click(); await visibleModel(26);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/brand-models-mobile.png' });
  });
  assert.deepEqual(errors, []); assert.deepEqual(writes, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/brand-models-failure.png', fullPage: true }).catch(() => {});
  throw error;
} finally {
  release?.();
  await writeFile('artifacts/browser-audit/brand-models-results.json', JSON.stringify({ results, errors, writes, requests }, null, 2));
  await context.close(); await browser.close();
}
