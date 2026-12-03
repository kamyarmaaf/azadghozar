// Synthetic API failures only; no real accounts, SMS or database writes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = process.env.BROWSER_BASE_URL || 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const prefix = '/api/v1/', retryName = 'تلاش دوباره برای دریافت آمار';
const results = [], errors = [], contexts = [];
const cases = [
  { role: 'gallery', url: '/dashboard/gallery', endpoint: 'businesses/me/dashboard/' },
  { role: 'agency', url: '/dashboard/agency', endpoint: 'businesses/me/dashboard/' },
  { role: 'seller', url: '/dashboard/seller/listings', endpoint: 'catalog/listings/mine-summary/' },
  { role: 'expert', url: '/dashboard/expert', endpoint: 'service-requests/expert/summary/' },
  { role: 'org', url: '/organization/reports', endpoint: 'operations/reports/organization/summary/' },
  { role: 'agency', url: '/dashboard/agency/stats', endpoint: 'businesses/me/agency-insights/', retry: 'تلاش دوباره برای دریافت گزارش عملکرد' },
];
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,OPTIONS', 'cache-control': 'private, no-store' };
async function send(route, json, status = 200) { await route.fulfill({ status, json, headers: cors }).catch(() => {}); }
async function client(test) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  contexts.push(context);
  const user = { id: 777728, role: test.role, username: 'synthetic-stats', display_name: 'آزمون آمار', first_name: 'آزمون', last_name: 'آمار', phone_number: '', profile_completed_at: new Date().toISOString(), business_access: ['agency', 'gallery'].includes(test.role) ? { id: 28, name: 'مجموعه آزمون', kind: test.role, can_manage_listings: true, can_manage_members: true } : null };
  const requests = [], writes = [];
  let failures = 2, hold = false, release;
  await context.addInitScript(user => {
    localStorage.setItem('azadgozar-access-token', 'synthetic-stats-access');
    localStorage.setItem('azadgozar-refresh-token', 'synthetic-stats-refresh');
    localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { isAuthenticated: true, currentUser: { id: user.id, role: user.role, name: user.display_name, profileCompleted: true, businessAccess: user.business_access } } }));
  }, user);
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    requests.push({ path, query: url.search });
    if (request.method() !== 'GET') { writes.push(path); return send(route, { detail: 'Unexpected write' }, 400); }
    if (path === prefix + test.endpoint) {
      if (failures > 0) { failures -= 1; return send(route, { detail: 'خطای آزمایشی آمار' }, 503); }
      if (hold) { hold = false; await new Promise(resolve => { release = resolve; }); }
    }
    if (path.endsWith('/auth/me/')) return send(route, user);
    if (path.endsWith('/operations/public/')) return send(route, { settings: { site_name: 'آزمون آمار', newsletter_enabled: false }, banners: [], stats: {} });
    if (path.endsWith('/businesses/me/dashboard/')) return send(route, { business: { id: 28, name: 'مجموعه آزمون', kind: user.role, logo: null, cover: null }, stats: { listing_count: 317, active_listing_count: 317, pending_listing_count: 0, sold_listing_count: 0, total_views: 317, member_count: 1 }, subscription: null });
    if (path.endsWith('/catalog/listings/mine-summary/')) return send(route, { total: 317, active: 317, pending: 0, views: 317, average_price: null });
    if (path.endsWith('/service-requests/expert/summary/')) return send(route, { assigned: 317, in_progress: 0, completed: 0 });
    if (path.endsWith('/businesses/me/agency-insights/')) return send(route, { since: new Date().toISOString(), until: new Date().toISOString(), views: 317, contacts: 0, previous_views: 0, previous_contacts: 0, enough_data: false, suggestions: [] });
    if (path.endsWith('/reports/organization/summary/')) return send(route, { totals: { cases: 317, permits: 0, listings: 0, businesses: 0 }, groups: { cases: {}, permits: {}, listings: {}, businesses: {} }, days: [], generated_at: new Date().toISOString() });
    if (path.endsWith('/reports/organization/rows/')) return send(route, { title: 'پرونده‌های آزمون', results: [], columns: [], states: {}, count: 0, next: null, previous: null, export_limit: 100000 });
    return send(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on('pageerror', error => errors.push({ role: test.role, error: error.message }));
  const retry = () => page.getByRole('button', { name: test.retry || retryName, exact: true });
  const count = () => requests.filter(item => item.path === prefix + test.endpoint).length;
  const lists = () => requests.filter(item => /\/(catalog\/listings|expert|organization\/rows)\/$/.test(item.path)).length;
  return { page, context, retry, count, lists, writes, hold: () => { hold = true; }, release: () => release?.(), failures: n => { failures = n; } };
}
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  for (const test of cases) {
    const env = await client(test), label = `${test.role}: ${test.endpoint}`;
    try {
      await env.page.goto(base + test.url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await env.retry().waitFor();
      // The first attempt and a failed retry must both expose a recovery action.
      await env.retry().click();
      await env.page.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent?.includes('خطای آزمایشی آمار'));
      await env.retry().waitFor();
      assert.equal(env.count(), 2);
      const listCount = env.lists();
      env.hold();
      const read = env.page.waitForRequest(request => new URL(request.url()).pathname === prefix + test.endpoint && request.method() === 'GET');
      await env.retry().click(); await read;
      await env.page.getByRole('status').filter({ hasText: /در حال دریافت/ }).first().waitFor();
      assert.equal(await env.retry().count(), 0, 'No duplicate retry while reading');
      env.release();
      const values = test.endpoint.endsWith('agency-insights/')
        ? env.page.locator('section').filter({ has: env.page.getByRole('heading', { name: 'گزارش عملکرد نمایندگی', exact: true }) })
        : env.page;
      await values.getByText('۳۱۷', { exact: true }).first().waitFor();
      assert.equal(env.count(), 3);
      assert.equal(env.lists(), listCount, 'Retry must not refetch lists');
      assert.deepEqual(env.writes, []);
      results.push({ name: label + ' — repeated failure, loading, scoped recovery', passed: true });
      console.log('PASS ' + label + ': repeated failure, loading and summary-only retry');
      await env.page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await env.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile overflow');
      results.push({ name: label + ' — mobile', passed: true });
      // Trigger another failed read, retry it, and leave before it returns.
      env.failures(1);
      await env.page.reload({ waitUntil: 'domcontentloaded' });
      await env.retry().waitFor(); env.hold();
      const started = env.page.waitForRequest(request => new URL(request.url()).pathname === prefix + test.endpoint && request.method() === 'GET');
      await env.retry().click(); await started;
      const cancelled = env.page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === prefix + test.endpoint);
      // SPA navigation runs the effect cleanup, rather than cancelling by document unload.
      await env.page.evaluate(() => { history.pushState({}, '', '/privacy'); window.dispatchEvent(new PopStateEvent('popstate')); });
      await cancelled; env.release();
      await env.page.getByRole('heading', { name: /حریم خصوصی/ }).first().waitFor();
      assert.equal(await env.retry().count(), 0);
      results.push({ name: label + ' — cancelled on leaving', passed: true });
      console.log('PASS ' + label + ': mobile layout and cancelled retry on leaving');
    } finally { env.release(); await env.context.close(); }
  }
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/dashboard-stats-retry-results.json', JSON.stringify({ results, errors }, null, 2));
  await Promise.all(contexts.map(context => context.close().catch(() => {})));
  await browser.close();
}
