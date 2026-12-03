// Manager UI contract tests with isolated synthetic records. No real listing is changed.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const user = { id: 777771, username: 'synthetic-listing-manager', display_name: 'مدیر آزمون آگهی', role: 'admin', is_staff: true, is_superuser: true, first_name: 'مدیر', last_name: 'آزمون', phone_number: '', profile_completed_at: new Date().toISOString(), business_access: null };
const states = ['active', 'pending', 'rejected', 'expired', 'sold'], labels = { active: 'فعال', pending: 'در انتظار بررسی', rejected: 'رد شده', expired: 'منقضی', sold: 'فروخته شده' };
const records = new Map(Array.from({ length: 45 }, (_, index) => {
  const id = index + 1, status = states[index % 5];
  return [id, { id, status, status_label: labels[status], owner_id: 5000 + id, owner_name: `مالک ${id}`, owner_phone: `+98912000${String(id).padStart(4, '0')}`, business_name: id === 41 ? 'گالری آزمون مدیر' : '', brand_name: 'Toyota', model_name: `Managed ${id}`, trim_name: 'XSE', production_year: 2024, price: 1000000000, city: 'تهران', view_count: id, requested_instant_sale: false, custom_title: '', rejection_reason: status === 'rejected' ? 'تصویر نیاز به اصلاح دارد' : '', created_at: new Date(Date.UTC(2026, 10, 1, 0, id)).toISOString(), updated_at: '2026-11-01T12:00:00.123456Z', published_at: status === 'pending' ? null : '2026-11-01T12:00:00Z', expires_at: status === 'expired' ? '2026-10-01T12:00:00Z' : '2027-01-01T12:00:00Z', publication_expired: status === 'expired', has_unsettled_auction: id === 36, is_instant_sale: false, is_special_sale: false, cover_image: '/images/car-1.jpg' }];
}));
const requests = [], writes = [], results = [], errors = [];
let failNextList = false, failNextDetail = false, conflictNext = false, holdList = false, holdWrite = false, releaseList, releaseWrite, listStarted, writeStarted, serial = 0;
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
async function reply(route, data, status = 200) { return route.fulfill({ status, json: data, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {}); }
await context.route('**/api/v1/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, query: url.search });
  if (path.endsWith('/auth/me/')) return reply(route, user);
  if (path.endsWith('/operations/public/')) return reply(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, banners: [], stats: {} });
  if (path.endsWith('/auth/dashboard/summary/')) return reply(route, { scope: 'platform', metrics: {}, user_growth: [], recent_admin_actions: [], business: null });
  if (path.endsWith('/catalog/listings/pending-queue/')) return reply(route, { results: [...records.values()].filter(item => item.status === 'pending').slice(0, 20), next: null, previous: null });
  if (path.endsWith('/catalog/listings/admin-list/')) {
    if (failNextList) { failNextList = false; return reply(route, { detail: 'خطای آزمایشی مدیریت آگهی‌ها' }, 503); }
    let rows = [...records.values()];
    const q = (url.searchParams.get('q') || '').toLowerCase(), status = url.searchParams.get('status');
    if (status) rows = rows.filter(item => item.status === status);
    if (q) rows = rows.filter(item => /^\d+$/.test(q) ? item.id === Number(q) : `${item.brand_name} ${item.model_name} ${item.city} ${item.owner_name} ${item.owner_phone} ${item.business_name}`.toLowerCase().includes(q));
    rows.sort((a, b) => url.searchParams.get('ordering') === 'oldest' ? a.id - b.id : b.id - a.id);
    const offset = Number(url.searchParams.get('cursor') || 0), link = value => '/api/v1/catalog/listings/admin-list/?cursor=' + value;
    const response = { results: rows.slice(offset, offset + 20).map(item => ({ ...item })), next: offset + 20 < rows.length ? link(offset + 20) : null, previous: offset ? link(Math.max(0, offset - 20)) : null };
    if (holdList) { holdList = false; listStarted(); await new Promise(resolve => { releaseList = resolve; }); }
    return reply(route, response);
  }
  const mutation = path.match(/\/catalog\/listings\/(\d+)\/(approve|reject|stop|requeue)\/$/);
  if (mutation) {
    const item = records.get(Number(mutation[1])), action = mutation[2], body = req.postDataJSON();
    writes.push({ id: item.id, action, body });
    if (holdWrite) { holdWrite = false; writeStarted(); await new Promise(resolve => { releaseWrite = resolve; }); }
    if (conflictNext || item.updated_at !== body.expected_updated_at) { conflictNext = false; return reply(route, { detail: 'آگهی پس از دریافت شما تغییر کرده است. جزئیات تازه را بررسی کنید.', code: 'listing_changed' }, 409); }
    if (action === 'approve') { item.status = 'active'; item.is_instant_sale = body.campaign === 'instant'; item.is_special_sale = body.campaign === 'special'; item.rejection_reason = ''; }
    if (action === 'reject' || action === 'stop') { item.status = 'rejected'; item.rejection_reason = (action === 'stop' ? 'توقف نمایش توسط مدیر: ' : '') + body.reason; }
    if (action === 'requeue') item.status = 'pending';
    item.status_label = labels[item.status]; item.updated_at = new Date(Date.now() + serial++).toISOString();
    return reply(route, item);
  }
  const detail = path.match(/\/catalog\/listings\/(\d+)\/$/);
  if (detail) {
    if (failNextDetail) { failNextDetail = false; return reply(route, { detail: 'خطای آزمایشی جزئیات' }, 503); }
    const item = records.get(Number(detail[1]));
    return reply(route, { ...item, description: `شرح کامل آگهی ${item.id}`, contact_number: item.owner_phone, mileage: 12000, body_condition_label: 'بدون رنگ', image_files: [{ id: item.id, file: base + '/images/car-1.jpg', sort_order: 0 }], video: null, video2: null });
  }
  return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'admin', dashboardPage: 'admin-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
const panel = () => page.getByRole('region', { name: 'مدیریت جامع آگهی‌ها', exact: true });
const row = id => panel().getByRole('article', { name: `آگهی شماره ${id}`, exact: true });
const modal = () => page.getByRole('dialog').last();
async function go(path) { await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 90000 }); }
async function waitRows(count) { await page.waitForFunction(count => document.querySelectorAll('[aria-label="مدیریت جامع آگهی‌ها"] article').length === count, count); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
async function search(value) { await panel().getByLabel('جست‌وجوی آگهی‌ها', { exact: true }).fill(value); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await step('all statuses load in bounded next/previous pages without also requesting the approval queue', async () => {
    await go('/dashboard/admin/listings'); await waitRows(20);
    assert.equal(requests.filter(item => item.path.endsWith('/pending-queue/')).length, 0);
    await row(45).waitFor(); await panel().getByRole('button', { name: 'بعدی', exact: true }).click(); await row(25).waitFor(); await waitRows(20);
    assert.equal(await row(45).count(), 0);
    await panel().getByRole('button', { name: 'قبلی', exact: true }).click(); await row(45).waitFor(); await waitRows(20);
  });
  await step('server search finds other pages, status and ordering filters reset the cursor', async () => {
    await search('Managed 1'); await row(1).waitFor();
    assert(requests.some(item => item.path.endsWith('/admin-list/') && new URLSearchParams(item.query).get('q') === 'Managed 1'));
    await search(''); await waitRows(20);
    await panel().getByLabel('وضعیت آگهی', { exact: true }).selectOption('expired'); await row(44).waitFor(); await waitRows(9);
    assert.equal(await panel().getByRole('button', { name: 'توقف نمایش', exact: true }).count(), 0);
    await panel().getByLabel('وضعیت آگهی', { exact: true }).selectOption(''); await waitRows(20);
    await panel().getByLabel('ترتیب آگهی‌ها', { exact: true }).selectOption('oldest'); await row(1).waitFor();
    await panel().getByLabel('ترتیب آگهی‌ها', { exact: true }).selectOption('newest'); await row(45).waitFor();
  });
  await step('details fetch fresh full data, recover from read errors and do not navigate away', async () => {
    failNextDetail = true; await row(41).getByRole('button', { name: 'جزئیات', exact: true }).click();
    await modal().getByRole('alert').filter({ hasText: 'خطای آزمایشی جزئیات' }).waitFor();
    await modal().getByRole('button', { name: 'دریافت دوبارهٔ جزئیات', exact: true }).click();
    await modal().getByText('شرح کامل آگهی 41', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/dashboard/admin/listings'); await page.keyboard.press('Escape');
  });
  await step('stopping an active ad requires a reason, sends its reviewed version and preserves its expiry', async () => {
    const before = records.get(41).expires_at;
    await row(41).getByRole('button', { name: 'توقف نمایش', exact: true }).click();
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).click(); assert.equal(writes.length, 0);
    await modal().getByLabel('دلیل تصمیم', { exact: true }).fill('شماره تماس آگهی معتبر نیست');
    const stamp = records.get(41).updated_at;
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await row(41).getByText('متوقف‌شده', { exact: true }).waitFor();
    assert.equal(records.get(41).expires_at, before); assert.equal(writes.at(-1).body.expected_updated_at, stamp);
    await row(41).getByText('توقف نمایش توسط مدیر: شماره تماس آگهی معتبر نیست', { exact: true }).waitFor();
  });
  await step('a stopped ad returns to pending review and then uses the explicit publication campaign', async () => {
    await row(41).getByRole('button', { name: 'بازگشت به بررسی', exact: true }).click();
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await row(41).getByRole('button', { name: 'تأیید', exact: true }).waitFor();
    await row(41).getByRole('button', { name: 'تأیید', exact: true }).click();
    await modal().getByLabel('نوع انتشار', { exact: true }).selectOption('instant');
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await row(41).getByRole('button', { name: 'توقف نمایش', exact: true }).waitFor();
    assert.equal(writes.at(-1).body.campaign, 'instant'); assert.equal(records.get(41).is_instant_sale, true);
  });
  await step('pending rejection records its reason and stale decisions have an explicit refresh path', async () => {
    await row(42).getByRole('button', { name: 'رد', exact: true }).click();
    await modal().getByLabel('دلیل تصمیم', { exact: true }).fill('تصویر خودرو نیاز به اصلاح دارد');
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await row(42).getByText('تصویر خودرو نیاز به اصلاح دارد', { exact: true }).waitFor();
    conflictNext = true; await row(41).getByRole('button', { name: 'توقف نمایش', exact: true }).click();
    await modal().getByLabel('دلیل تصمیم', { exact: true }).fill('دلیل تازه برای بررسی مجدد');
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await modal().getByRole('alert').filter({ hasText: 'آگهی پس از دریافت شما تغییر کرده' }).waitFor();
    assert.equal(records.get(41).status, 'active');
    await modal().getByRole('button', { name: 'بستن و دریافت اطلاعات تازه', exact: true }).click(); await row(41).waitFor();
  });
  await step('unsettled auctions have a visible handoff instead of a misleading stop action', async () => {
    await row(36).getByText('توقف نمایش به تعیین تکلیف مزایده و معامله نیاز دارد.', { exact: true }).waitFor();
    assert.equal(await row(36).getByRole('button', { name: 'توقف نمایش', exact: true }).count(), 0);
    assert.equal(await row(36).getByRole('button', { name: 'تعیین تکلیف مزایده', exact: true }).count(), 1);
  });
  await step('rapid confirmation sends one write and keeps the dialog open while saving', async () => {
    await row(31).getByRole('button', { name: 'توقف نمایش', exact: true }).click();
    await modal().getByLabel('دلیل تصمیم', { exact: true }).fill('توقف آزمایشی با تأیید مدیر');
    const from = writes.length, pending = new Promise(resolve => { writeStarted = resolve; }); holdWrite = true;
    await modal().getByRole('button', { name: 'ثبت تصمیم', exact: true }).evaluate(button => { button.click(); button.click(); });
    await pending; await page.keyboard.press('Escape'); assert.equal(await modal().count(), 1); assert.equal(writes.length - from, 1);
    releaseWrite(); await row(31).getByText('متوقف‌شده', { exact: true }).waitFor();
  });
  await step('read errors offer retry and changing tabs cancels the list request', async () => {
    failNextList = true; await panel().getByRole('button', { name: 'به‌روزرسانی', exact: true }).click();
    await panel().getByRole('alert').filter({ hasText: 'خطای آزمایشی مدیریت آگهی‌ها' }).waitFor(); assert.equal(await panel().locator('article').count(), 0);
    await panel().getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await waitRows(20);
    const pending = new Promise(resolve => { listStarted = resolve; }); holdList = true;
    await panel().getByRole('button', { name: 'به‌روزرسانی', exact: true }).click(); await pending;
    const aborted = page.waitForEvent('requestfailed', req => req.url().includes('/catalog/listings/admin-list/'));
    await page.getByRole('tab', { name: 'داشبورد', exact: true }).click(); await aborted; releaseList();
    await page.getByText('نیازمند تصمیم', { exact: true }).waitFor();
    assert.equal(await panel().count(), 0); assert(requests.some(item => item.path.endsWith('/pending-queue/')));
  });
  await step('mobile controls, rows and review popup fit the viewport', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await go('/dashboard/admin/listings'); await waitRows(20);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await row(26).getByRole('button', { name: 'توقف نمایش', exact: true }).click();
    await modal().getByLabel('دلیل تصمیم', { exact: true }).fill('دلیل تصمیم مدیر در نمایش موبایل');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/admin-listings-mobile.png', fullPage: true });
    await modal().getByRole('button', { name: 'انصراف', exact: true }).click();
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/admin-listings-failure.png', fullPage: true }).catch(() => {});
  console.error('Page errors: ' + JSON.stringify(errors)); throw error;
} finally {
  releaseList?.(); releaseWrite?.();
  await writeFile('artifacts/browser-audit/admin-listings-results.json', JSON.stringify({ api: 'synthetic; no real listing or wallet modifications', results, requests, writes, errors }, null, 2));
  await browser.close();
}
