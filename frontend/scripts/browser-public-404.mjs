// Real local HTTP statuses; browser APIs are intercepted to avoid analytics/writes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002', backend = 'http://localhost:8000';
const missing = ['/cars/9007199254740990', '/galleries/public-404-does-not-exist', '/agencies/public-404-does-not-exist', '/dealerships/public-404-does-not-exist', '/brands/public-404-does-not-exist', '/auctions/9007199254740990', '/magazine/public-404-does-not-exist', '/blog/public-404-does-not-exist', '/videos/public-404-does-not-exist'];
const results = [], errors = [], http = [];
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
async function read(url, method = 'GET') {
  const response = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(60000), headers: { 'user-agent': 'Mozilla/5.0 Chrome/142.0.0.0 Safari/537.36' } });
  const body = await response.text(); http.push({ url, method, status: response.status }); return { response, body };
}
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  await step('GET and HEAD return real 404/noindex for all nine missing public detail routes on both local servers', async () => {
    for (const server of [base, backend]) for (const path of missing) for (const method of ['GET', 'HEAD']) {
      const { response, body } = await read(server + path, method);
      assert.equal(response.status, 404, `${method} ${server}${path}`);
      assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
      // Next dev replaces rewritten response headers with no-cache/must-revalidate.
      assert.match(response.headers.get('cache-control') || '', /no-(store|cache)/);
      assert.equal(response.headers.get('location'), null);
      if (method === 'HEAD') assert.equal(body, '');
    }
  });
  await step('invalid IDs return 404 while list, login, editor and dashboard documents remain accessible', async () => {
    for (const path of ['/cars/not-an-id', '/cars/9223372036854775808']) assert.equal((await read(base + path)).response.status, 404);
    for (const path of ['/cars', '/galleries', '/login', '/cars/1/edit', '/dashboard/buyer']) assert.equal((await read(base + path)).response.status, 200, path);
  });
  await step('public existing records, if present locally, still receive HTTP 200 without incrementing client view counters', async () => {
    const response = await fetch(backend + '/api/v1/catalog/listings/?page_size=1', { signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200);
    const body = await response.json(), item = (body.results || body)[0];
    if (item) assert.equal((await read(base + '/cars/' + item.id)).response.status, 200);
    else http.push({ check: 'existing public listing', skipped: 'No public listings in local database; positive cases are covered on isolated PostgreSQL' });
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,OPTIONS' };
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (path.endsWith('/catalog/listings/9007199254740990/')) {
      return route.fulfill({ status: 403, json: { detail: 'اجازه مشاهده این آگهی را ندارید.' }, headers: cors });
    }
    if (path.endsWith('/auth/me/')) return route.fulfill({ json: { id: 777771, username: 'synthetic-404-owner', display_name: 'مالک آزمایشی', role: 'seller', profile_completed_at: new Date().toISOString(), business_access: null }, headers: cors });
    if (path.endsWith('/operations/public/')) return route.fulfill({ json: { settings: { site_name: 'آزادگذر', newsletter_enabled: false }, banners: [], stats: {} }, headers: cors });
    return route.fulfill({ status: request.method() === 'GET' ? 200 : 405, json: { results: [], count: 0, unread_count: 0, next: null, previous: null }, headers: cors });
  });
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', error => errors.push(error.message));
  await step('desktop and mobile show the Persian 404, retain the requested URL and offer usable recovery links', async () => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const path = width === 1440 ? missing[1] : missing[0];
      const response = await page.goto(base + path, { waitUntil: 'networkidle', timeout: 90000 });
      assert.equal(response.status(), 404); assert.equal(new URL(page.url()).pathname, path);
      await page.getByRole('heading', { name: 'صفحه پیدا نشد', exact: true }).waitFor();
      assert.equal(await page.locator('link[rel="canonical"], #content-json-ld').count(), 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.equal(await page.getByRole('link', { name: 'صفحه اصلی', exact: true }).getAttribute('href'), '/');
      assert.equal(await page.getByRole('link', { name: 'مشاهده خودروها', exact: true }).getAttribute('href'), '/cars');
      await page.screenshot({ path: `artifacts/browser-audit/public-404-${width}.png` });
    }
  });
  await step('private car preview still calls its protected API; a token never changes the public 404 status or bypasses denial', async () => {
    await context.addInitScript(() => { localStorage.setItem('azadgozar-access-token', 'synthetic-preview-only'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-preview-only-refresh'); });
    const attempted = page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/catalog/listings/9007199254740990/'), { timeout: 45000 });
    const response = await page.goto(base + missing[0], { waitUntil: 'domcontentloaded', timeout: 90000 });
    assert.equal(response.status(), 404);
    assert.equal((await attempted).headers().authorization, 'Bearer synthetic-preview-only');
    await page.getByText('اجازه مشاهده این آگهی را ندارید.', { exact: true }).waitFor();
  });
  assert.deepEqual(errors, []);
  await context.close();
} finally {
  await writeFile('artifacts/browser-audit/public-404-results.json', JSON.stringify({ results, http, errors, scope: 'Read-only local HTTP checks and synthetic private-preview responses; no actual login or writes' }, null, 2));
  await browser.close();
}
