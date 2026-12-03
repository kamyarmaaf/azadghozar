// Isolated browser data: no real favorite or account is modified.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const user = { id: 777773, username: 'synthetic-favorites', display_name: 'کاربر آزمون علاقه‌مندی', role: 'buyer', first_name: 'کاربر', last_name: 'آزمون', profile_completed_at: new Date().toISOString(), phone_number: '', business_access: null };
const car = id => ({ id, brand_name: 'Toyota', model_name: `Favorite ${id}`, trim_name: 'XSE', production_year: 2024, mileage: 1000, city: 'تهران', province: 'تهران', price: 1000000000, price_type: 'fixed', plate_type: 'national', plate_type_label: 'ملی', status: 'active', owner: 444444, owner_name: 'فروشنده آزمون', owner_role_label: 'فروشنده', contact_number: '', image_files: [], cover_image: '/images/car-1.jpg', fuel_type: 'gasoline', transmission: 'automatic', body_type: 'سدان', description: 'خودروی آزمایشی', features: [], is_instant_sale: false, is_special_sale: false });
let favoriteIds = [...Array.from({ length: 61 }, (_, index) => index + 1), 150];
const requests = [], errors = [], results = [];
let failNext = false, holdNext = false, release, started, holdStatus = false, releaseStatus, statusStarted;
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' };
await context.route('**/api/v1/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  let data = { results: [], count: 0, next: null, previous: null, unread_count: 0 }, status = 200;
  if (path.endsWith('/auth/me/')) data = user;
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/catalog/favorites/status/')) {
    const ids = (url.searchParams.get('ids') || '').split(',').map(Number);
    requests.push({ kind: 'status', ids }); data = { favorite_ids: ids.filter(id => favoriteIds.includes(id)) };
    if (holdStatus) { holdStatus = false; statusStarted(); await new Promise(resolve => { releaseStatus = resolve; }); }
  } else if (path.endsWith('/catalog/favorites/')) {
    if (req.method() === 'POST') {
      const id = req.postDataJSON().listing_id;
      if (!favoriteIds.includes(id)) favoriteIds.unshift(id);
      requests.push({ kind: 'add', id }); data = { id, listing: car(id), created_at: new Date().toISOString() }; status = 201;
    } else {
      const size = Math.min(Number(url.searchParams.get('page_size') || 12), 24), page = Number(url.searchParams.get('page') || 1);
      requests.push({ kind: 'list', size, page });
      if (failNext) { failNext = false; status = 503; data = { detail: 'خطای آزمایشی علاقه‌مندی‌ها' }; }
      else if (page > 1 && (page - 1) * size >= favoriteIds.length) { status = 404; data = { detail: 'Invalid page.' }; }
      else data = { count: favoriteIds.length, next: page * size < favoriteIds.length ? '?page=' + (page + 1) : null, previous: page > 1 ? '?page=' + (page - 1) : null, results: favoriteIds.slice((page - 1) * size, page * size).map(id => ({ id, listing: car(id), created_at: new Date().toISOString() })) };
      if (holdNext) { holdNext = false; started(); await new Promise(resolve => { release = resolve; }); }
    }
  } else if (/\/catalog\/favorites\/\d+\/$/.test(path)) {
    const id = Number(path.split('/').at(-2)); favoriteIds = favoriteIds.filter(value => value !== id);
    requests.push({ kind: 'remove', id });
    return route.fulfill({ status: 204, headers: cors }).catch(() => {});
  }
  if (path.endsWith('/catalog/listings/')) data = { results: [150, 200, 201].map(car), count: 3, next: null, previous: null };
  if (/\/catalog\/listings\/\d+\/$/.test(path)) data = car(Number(path.split('/').at(-2)));
  return route.fulfill({ status, json: data, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {});
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'buyer', dashboardPage: 'buyer-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
const pager = () => page.getByRole('navigation', { name: 'صفحه‌بندی علاقه‌مندی‌ها', exact: true });
const removes = () => page.getByRole('button', { name: 'حذف از علاقه‌مندی‌ها', exact: true });
async function waitRows(count) { await page.waitForFunction(count => document.querySelectorAll('button[aria-label="حذف از علاقه‌مندی‌ها"]').length === count, count); }
async function go(path) { await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 90000 }); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await step('standalone favorites request one bounded page and replace rows on next/previous', async () => {
    await go('/favorites'); await waitRows(12);
    assert.equal(requests.filter(req => req.kind === 'list').length, 1);
    assert.equal(requests.find(req => req.kind === 'list').size, 12);
    assert.equal(await page.getByText('Toyota Favorite 1', { exact: true }).count(), 1);
    await pager().getByRole('button', { name: 'بعدی', exact: true }).click();
    await page.getByText('Toyota Favorite 13', { exact: true }).waitFor(); await waitRows(12);
    assert.equal(await page.getByText('Toyota Favorite 1', { exact: true }).count(), 0);
    await pager().getByRole('button', { name: 'قبلی', exact: true }).click();
    await page.getByText('Toyota Favorite 1', { exact: true }).waitFor(); await waitRows(12);
  });
  await step('last-page removal returns to a bounded previous page and preserves the total', async () => {
    for (let target = 2; target <= 6; target++) {
      await pager().getByRole('button', { name: 'بعدی', exact: true }).click();
      await pager().getByText(`صفحه ${target.toLocaleString('fa-IR')}`, { exact: true }).waitFor();
      await waitRows(target === 6 ? 2 : 12);
    }
    await removes().last().click(); await waitRows(1);
    await removes().last().click();
    await pager().getByText('صفحه ۵', { exact: true }).waitFor(); await waitRows(12);
    assert.equal(favoriteIds.length, 60);
    await page.getByText('۶۰ خودرو ذخیره شده', { exact: true }).waitFor();
    assert(await pager().getByRole('button', { name: 'بعدی', exact: true }).isDisabled());
  });
  await step('failed reads show retry instead of a false empty list', async () => {
    failNext = true; await go('/favorites');
    await page.getByText('دریافت علاقه‌مندی‌ها ناموفق بود', { exact: true }).waitFor(); assert.equal(await removes().count(), 0);
    await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await waitRows(12);
  });
  await step('buyer dashboard requests only three preview rows and its favorites tab is paginated', async () => {
    const from = requests.length; await go('/dashboard/buyer');
    await page.getByRole('button', { name: /Toyota Favorite 1 / }).waitFor();
    const reads = requests.slice(from).filter(req => req.kind === 'list');
    assert.equal(reads.length, 1); assert.equal(reads[0].size, 3);
    await go('/dashboard/buyer/favorites'); await waitRows(12);
    await pager().getByRole('button', { name: 'بعدی', exact: true }).click();
    await page.getByRole('heading', { name: 'Toyota Favorite 13 XSE', exact: true }).waitFor(); await waitRows(12);
    assert.equal(await page.getByRole('heading', { name: 'Toyota Favorite 1 XSE', exact: true }).count(), 0);
  });
  await step('leaving the active tab cancels a read and ignores its late response', async () => {
    const pending = new Promise(resolve => { started = resolve; }); holdNext = true;
    await pager().getByRole('button', { name: 'بعدی', exact: true }).click(); await pending;
    const aborted = page.waitForEvent('requestfailed', req => new URL(req.url()).pathname.endsWith('/catalog/favorites/'), { timeout: 10000 });
    await page.getByRole('tab', { name: 'اعلان‌ها', exact: true }).click();
    await aborted; release(); await page.waitForTimeout(100);
    assert.equal(await pager().count(), 0); assert.equal(await removes().count(), 0);
  });
  await step('public pages check only visible heart IDs without fetching favorite pages', async () => {
    favoriteIds.push(150);
    const from = requests.length; await go('/cars');
    await page.getByRole('button', { name: 'حذف از علاقه‌مندی‌ها', exact: true }).waitFor();
    assert.equal(requests.slice(from).filter(req => req.kind === 'list').length, 0);
    const checks = requests.slice(from).filter(req => req.kind === 'status');
    assert(checks.length && checks.every(req => req.ids.length <= 3));
    await page.getByRole('button', { name: 'حذف از علاقه‌مندی‌ها', exact: true }).click();
    assert(!favoriteIds.includes(150));
    await page.getByRole('button', { name: 'افزودن به علاقه‌مندی‌ها', exact: true }).first().waitFor();
    await go('/cars/150');
    await page.getByRole('button', { name: 'علاقه‌مندی', exact: true }).waitFor();
    assert.equal(requests.slice(from).filter(req => req.kind === 'list').length, 0);
  });
  await step('a heart clicked before its status read completes performs the correct removal', async () => {
    favoriteIds.push(150);
    const pending = new Promise(resolve => { statusStarted = resolve; }); holdStatus = true;
    await go('/cars'); await pending;
    await page.getByRole('button', { name: 'افزودن به علاقه‌مندی‌ها', exact: true }).first().click();
    await page.waitForTimeout(150); releaseStatus();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="افزودن به علاقه‌مندی‌ها"]:disabled'));
    assert(!favoriteIds.includes(150));
    assert.equal(requests.filter(req => req.kind === 'add').length, 0);
  });
  await step('mobile favorites keep bounded rows and fit the viewport', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await go('/dashboard/buyer/favorites'); await waitRows(12);
    await pager().getByRole('button', { name: 'بعدی', exact: true }).click();
    await pager().getByText('صفحه ۲', { exact: true }).waitFor(); await waitRows(12);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/favorites-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/favorites-failure.png', fullPage: true }).catch(() => {});
  console.error('Page errors: ' + JSON.stringify(errors)); throw error;
} finally {
  release?.(); releaseStatus?.();
  await writeFile('artifacts/browser-audit/favorites-pagination-results.json', JSON.stringify({ api: 'synthetic; no real account writes', results, requests, errors }, null, 2));
  await browser.close();
}
