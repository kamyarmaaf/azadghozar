// Synthetic API failures in isolated Chrome contexts; no real account writes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const user = { id: 777772, username: 'synthetic-selection-errors', display_name: 'کاربر آزمون خطای فهرست', role: 'buyer', first_name: 'کاربر', last_name: 'آزمون', profile_completed_at: new Date().toISOString(), phone_number: '', business_access: null };
const car = id => ({ id, brand_name: 'Toyota', model_name: `Selection ${id}`, trim_name: 'XSE', production_year: 2024, mileage: 1000, city: 'تهران', province: 'تهران', color: 'سفید', body_type: 'سدان', price: 1000000000, price_type: 'fixed', plate_type: 'national', plate_type_label: 'ملی', status: 'active', owner: 444444, owner_name: 'فروشنده آزمون', owner_role_label: 'فروشنده', contact_number: '', image_files: [], cover_image: '/images/car-1.jpg', fuel_type: 'gasoline', transmission: 'automatic', drivetrain: 'fwd', engine_description: '2000 cc', condition_label: 'سالم', body_condition_label: 'سالم', chassis_condition_label: 'سالم', engine_condition_label: 'سالم', insurance_months: null, description: 'خودروی آزمایشی', features: [], is_instant_sale: false, is_special_sale: false });
let favoriteMode = 'network', comparisonMode = 'network', candidateMode = 'network', moreMode = 'server';
let holdComparison = false, holdCandidate = false, holdMore = false, comparisonStarted, candidateStarted, moreStarted;
let releaseComparison, releaseCandidate, releaseMore;
const errors = [], results = [], requests = [];
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' };
async function respond(route, data, status = 200) { return route.fulfill({ status, json: data, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {}); }
async function failure(route, mode, message) {
  if (mode === 'network') { await route.abort('failed'); return true; }
  if (mode === 'server') { await respond(route, { detail: message }, 503); return true; }
  if (mode === 'malformed') { await respond(route, { detail: 'Invalid upstream response' }); return true; }
  return false;
}
await context.route('**/api/v1/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, query: url.search });
  if (path.endsWith('/auth/me/')) return respond(route, user);
  if (path.endsWith('/operations/public/')) return respond(route, { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: {} });
  if (path.endsWith('/catalog/favorites/')) {
    if (await failure(route, favoriteMode, 'خطای آزمایشی علاقه‌مندی‌ها')) return;
    return respond(route, { count: favoriteMode === 'empty' ? 0 : 1, next: null, previous: null, results: favoriteMode === 'empty' ? [] : [{ id: 55, listing: car(55), created_at: new Date().toISOString() }] });
  }
  if (path.endsWith('/catalog/listings/comparison/')) {
    const mode = comparisonMode;
    if (holdComparison) { holdComparison = false; comparisonStarted(); await new Promise(resolve => { releaseComparison = resolve; }); }
    if (await failure(route, mode, 'خطای آزمایشی مقایسه')) return;
    const ids = (url.searchParams.get('ids') || '').split(',').map(Number);
    return respond(route, mode === 'partial' ? [car(ids[0])] : mode === 'empty' ? [] : ids.map(car));
  }
  if (path.endsWith('/catalog/listings/comparison-candidates/')) {
    const more = url.searchParams.has('cursor'), mode = more ? moreMode : candidateMode;
    if (holdCandidate && !more) { holdCandidate = false; candidateStarted(); await new Promise(resolve => { releaseCandidate = resolve; }); }
    if (holdMore && more) { holdMore = false; moreStarted(); await new Promise(resolve => { releaseMore = resolve; }); }
    if (await failure(route, mode, more ? 'خطای آزمایشی ادامه فهرست' : 'خطای آزمایشی جست‌وجو')) return;
    const ids = mode === 'empty' ? [] : more ? [55] : [33, 44];
    return respond(route, { results: ids.map(car), previous: null, next: !more && mode !== 'empty' ? '/api/v1/catalog/listings/comparison-candidates/?cursor=next' : null });
  }
  return respond(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'buyer', dashboardPage: 'buyer-dashboard', profileCompleted: true }, isAuthenticated: true } }));
  if (!sessionStorage.getItem('azadgozar-comparison-session')) sessionStorage.setItem('azadgozar-comparison-session', JSON.stringify({ version: 0, state: { selectedIds: [11, 22] } }));
}, user);
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
let documentLoads = 0; page.on('request', req => { if (req.isNavigationRequest() && req.frame() === page.mainFrame()) documentLoads++; });
async function go(path) { await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 90000 }); }
async function ids() { return page.evaluate(() => JSON.parse(sessionStorage.getItem('azadgozar-comparison-session')).state.selectedIds); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
const dialog = () => page.getByRole('dialog');
const selectionEmpty = () => page.getByText('هنوز خودرویی برای مقایسه انتخاب نکرده‌اید.', { exact: true });
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await step('buyer comparison network failure shows retry and preserves selected IDs', async () => {
    await go('/dashboard/buyer/compare');
    await page.getByRole('alert').filter({ hasText: 'ارتباط با سرور' }).waitFor(); assert.equal(await selectionEmpty().count(), 0);
    assert.deepEqual(await ids(), [11, 22]); const loads = documentLoads;
    comparisonMode = 'ok'; await page.getByRole('button', { name: 'تلاش دوباره برای دریافت مقایسه', exact: true }).click();
    await page.getByRole('heading', { name: 'Toyota Selection 11', exact: true }).waitFor();
    assert.equal(documentLoads, loads); assert.deepEqual(await ids(), [11, 22]);
  });
  await step('full comparison rejects malformed and failed responses without clearing the selection or reloading the document', async () => {
    comparisonMode = 'malformed'; await go('/compare');
    await page.getByRole('alert').filter({ hasText: 'پاسخ اطلاعات مقایسه معتبر نیست' }).waitFor();
    assert.deepEqual(await ids(), [11, 22]); const loads = documentLoads;
    comparisonMode = 'server'; await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی مقایسه' }).waitFor(); assert.deepEqual(await ids(), [11, 22]);
    comparisonMode = 'ok'; await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await page.getByRole('table').waitFor(); assert.equal(documentLoads, loads);
  });
  await step('favorite pages and preview show failures distinctly and retry their own reads', async () => {
    favoriteMode = 'network'; await go('/favorites');
    await page.getByText('دریافت علاقه‌مندی‌ها ناموفق بود', { exact: true }).waitFor(); assert.equal(await page.getByText('لیست خالی است', { exact: true }).count(), 0);
    favoriteMode = 'malformed'; await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'پاسخ فهرست علاقه‌مندی‌ها معتبر نیست' }).waitFor();
    favoriteMode = 'ok'; await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await page.getByRole('heading', { name: 'Toyota Selection 55', exact: true }).waitFor();
    favoriteMode = 'server'; await go('/dashboard/buyer');
    await page.getByRole('alert').filter({ hasText: 'دریافت علاقه‌مندی‌ها انجام نشد.' }).waitFor();
    assert.equal(await page.getByText('هنوز آگهی‌ای به علاقه‌مندی‌ها اضافه نکرده‌اید.', { exact: true }).count(), 0);
    favoriteMode = 'ok'; await page.getByRole('button', { name: 'تلاش دوباره برای دریافت علاقه‌مندی‌ها', exact: true }).click();
    await page.getByRole('button', { name: /Toyota Selection 55/ }).waitFor();
    favoriteMode = 'network'; await go('/dashboard/buyer/favorites');
    await page.getByRole('alert').filter({ hasText: 'ارتباط با سرور' }).waitFor();
    assert.equal(await page.getByText('هنوز آگهی‌ای ذخیره نکرده‌اید', { exact: true }).count(), 0);
    favoriteMode = 'ok'; await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await page.getByRole('heading', { name: 'Toyota Selection 55 XSE', exact: true }).waitFor();
  });
  await step('candidate failure is not no matches, and retry can recover or confirm an empty search', async () => {
    await go('/compare'); await page.getByRole('table').waitFor();
    candidateMode = 'network'; await page.getByRole('button', { name: 'افزودن خودرو', exact: true }).first().click();
    await dialog().getByRole('alert').filter({ hasText: 'ارتباط با سرور' }).waitFor();
    assert.equal(await dialog().getByText('آگهی مطابق جست‌وجو پیدا نشد.', { exact: true }).count(), 0);
    candidateMode = 'empty'; await dialog().getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await dialog().getByText('آگهی مطابق جست‌وجو پیدا نشد.', { exact: true }).waitFor();
    candidateMode = 'ok'; await dialog().getByPlaceholder('جست‌وجوی برند، مدل، تیپ یا شهر...').fill('Toyota');
    await dialog().getByText('Toyota Selection 33', { exact: true }).waitFor();
  });
  await step('a failed next candidate page preserves previous rows and has a working retry', async () => {
    await dialog().getByRole('button', { name: 'نمایش آگهی‌های بیشتر', exact: true }).click();
    await dialog().getByRole('alert').filter({ hasText: 'خطای آزمایشی ادامه فهرست' }).waitFor();
    assert.equal(await dialog().getByText('Toyota Selection 33', { exact: true }).count(), 1);
    moreMode = 'ok'; await dialog().getByRole('button', { name: 'تلاش دوباره برای دریافت ادامه', exact: true }).click();
    await dialog().getByText('Toyota Selection 55', { exact: true }).waitFor();
    assert.equal(await dialog().getByRole('alert').count(), 0);
  });
  await step('changing search cancels an older request and its late failure cannot replace new results', async () => {
    const pending = new Promise(resolve => { candidateStarted = resolve; }); candidateMode = 'server'; holdCandidate = true;
    await dialog().getByPlaceholder('جست‌وجوی برند، مدل، تیپ یا شهر...').fill('old'); await pending;
    const aborted = page.waitForEvent('requestfailed', req => req.url().includes('/comparison-candidates/') && req.url().includes('q=old'));
    candidateMode = 'ok'; await dialog().getByPlaceholder('جست‌وجوی برند، مدل، تیپ یا شهر...').fill('new');
    await aborted; await dialog().getByText('Toyota Selection 33', { exact: true }).waitFor(); releaseCandidate();
    await page.waitForTimeout(100); assert.equal(await dialog().getByRole('alert').count(), 0);
  });
  await step('closing the picker aborts its next-page read and reopening works', async () => {
    const pending = new Promise(resolve => { moreStarted = resolve; }); holdMore = true;
    await dialog().getByRole('button', { name: 'نمایش آگهی‌های بیشتر', exact: true }).click(); await pending;
    const aborted = page.waitForEvent('requestfailed', req => req.url().includes('cursor=next'));
    await page.keyboard.press('Escape'); await aborted; releaseMore();
    await page.getByRole('button', { name: 'افزودن خودرو', exact: true }).first().click();
    await dialog().getByText('Toyota Selection 33', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
  });
  await step('leaving comparison ignores an old error and does not corrupt the next tab', async () => {
    comparisonMode = 'server'; holdComparison = true; const pending = new Promise(resolve => { comparisonStarted = resolve; });
    await go('/dashboard/buyer/compare'); await pending;
    const aborted = page.waitForEvent('requestfailed', req => req.url().includes('/listings/comparison/?'));
    await page.getByRole('tab', { name: 'داشبورد', exact: true }).click(); await aborted; releaseComparison();
    await page.getByRole('button', { name: /Toyota Selection 55/ }).waitFor();
    assert.equal(await page.getByRole('alert').filter({ hasText: /خطای آزمایشی مقایسه|پاسخ اطلاعات مقایسه|دریافت اطلاعات مقایسه/ }).count(), 0);
    assert.deepEqual(await ids(), [11, 22]);
  });
  await step('mobile errors offer retry without false empty messages or horizontal overflow', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); comparisonMode = 'network'; await go('/dashboard/buyer/compare');
    await page.getByRole('alert').filter({ hasText: 'ارتباط با سرور' }).waitFor(); assert.equal(await selectionEmpty().count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    comparisonMode = 'ok'; await page.getByRole('button', { name: 'تلاش دوباره برای دریافت مقایسه', exact: true }).click();
    await page.getByRole('heading', { name: 'Toyota Selection 11', exact: true }).waitFor();
    await page.screenshot({ path: 'artifacts/browser-audit/selection-errors-mobile.png', fullPage: true });
  });
  await step('only a successful response can establish an empty favorite list or remove an unavailable comparison', async () => {
    favoriteMode = 'empty'; await go('/favorites'); await page.getByText('لیست خالی است', { exact: true }).waitFor();
    comparisonMode = 'partial'; await go('/compare'); await page.getByRole('table').waitFor();
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('azadgozar-comparison-session')).state.selectedIds.length === 1);
    assert.deepEqual(await ids(), [11]);
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/selection-errors-failure.png', fullPage: true }).catch(() => {});
  console.error('Page errors: ' + JSON.stringify(errors)); throw error;
} finally {
  releaseComparison?.(); releaseCandidate?.(); releaseMore?.();
  await writeFile('artifacts/browser-audit/selection-errors-results.json', JSON.stringify({ api: 'synthetic; explicit failed, malformed, empty, delayed and successful responses', results, requests, errors }, null, 2));
  await browser.close();
}
