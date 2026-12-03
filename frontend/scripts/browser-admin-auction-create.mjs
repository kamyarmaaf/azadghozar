// Isolated UI contract tests. All API calls use synthetic data; no real auction or wallet is changed.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002', root = '/api/v1/catalog/auctions/admin/';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-US', timezoneId: 'Asia/Tehran', reducedMotion: 'reduce' });
const now = Date.now(), later = days => new Date(now + days * 86400000).toISOString();
const user = { id: 777781, username: 'synthetic-auction-manager', display_name: 'مدیر آزمون مزایده', role: 'admin', is_staff: true, is_superuser: true, first_name: 'مدیر', last_name: 'مزایده', phone_number: '', profile_completed_at: later(0), business_access: null };
const cars = new Map(Array.from({ length: 35 }, (_, index) => [index + 1, { id: index + 1, title: `Toyota Candidate ${index + 1}`, city: 'تهران', owner_name: 'فروشنده آزمون', expires_at: later(10), updated_at: later(-1), eligible: true, cover: '/images/car-1.jpg' }]));
const records = new Map(), keys = new Map(), requests = [], writes = [], results = [], errors = [];
let serial = 1, newId = 100, failCandidates = false, failConfiguration = false, failList = false, conflictPublish = false, loseCreateReply = false;
let holdWrite = false, writeStarted, releaseWrite, holdCandidates = false, candidatesStarted, releaseCandidates;
const timestamp = () => new Date(now + serial++ * 1000).toISOString();
function item(id, listingId, override = {}) {
  return { id, title: cars.get(listingId).title, listing_id: listingId, listing_updated_at: cars.get(listingId).updated_at, listing_expires_at: later(10), starts_at: later(2), ends_at: later(3), start_price: '4000000000', min_increment: '50000000', deposit_amount: '20000000', bid_count: 0, published: false, first_published_at: null, updated_at: timestamp(), status: null, seller: null, winner: null, winning_amount: null, buyer_confirmed: false, seller_confirmed: false, ...override };
}
records.set(1, item(1, 1, { published: true, first_published_at: later(-4), starts_at: later(-3), ends_at: later(-2), bid_count: 3, status: 'pending', seller: 'فروشنده قبلی', winner: 'خریدار قبلی', winning_amount: '4500000000' }));
records.set(2, item(2, 2, { published: true, first_published_at: later(-1) }));
records.set(3, item(3, 3, { starts_at: later(-2), ends_at: later(-1) }));
function dto(record, full = false) {
  const listing = cars.get(record.listing_id), locked = !!record.bid_count || !!record.status;
  return { ...record, title: listing.title, listing_updated_at: listing.updated_at, listing_expires_at: listing.expires_at,
    draft_editable: !record.published && !record.first_published_at && !locked,
    publishable: !record.published && Date.parse(record.starts_at) > now && !locked && listing.eligible,
    withdrawable: record.published && Date.parse(record.starts_at) > now && !locked,
    archivable: !record.published && !locked, deposit_editable: Date.parse(record.starts_at) > now && !locked,
    publication_block_reason: listing.eligible ? '' : 'آگهی دیگر فعال نیست.', ...(full ? { listing: { ...listing } } : {}) };
}
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
async function reply(route, data, status = 200) { return route.fulfill({ status, json: data, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {}); }
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, query: url.search, method });
  if (path.endsWith('/auth/me/')) return reply(route, user);
  if (path.endsWith('/operations/public/')) return reply(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, banners: [], stats: {} });
  if (path.endsWith('/auth/dashboard/summary/')) return reply(route, { scope: 'platform', metrics: {}, user_growth: [], recent_admin_actions: [], business: null });
  if (path === root && method === 'GET') {
    if (failList) { failList = false; return reply(route, { detail: 'خطای آزمایشی فهرست مزایده‌ها' }, 503); }
    const rows = [...records.values()].sort((a, b) => b.id - a.id), offset = (Number(url.searchParams.get('page') || 1) - 1) * 20;
    return reply(route, { results: rows.slice(offset, offset + 20).map(record => dto(record)), next: offset + 20 < rows.length ? root + '?page=2' : null, previous: offset ? root : null });
  }
  if (path === root + 'candidates/') {
    if (failCandidates) { failCandidates = false; return reply(route, { detail: 'خطای آزمایشی خودروها' }, 503); }
    let rows = [...cars.values()].filter(car => car.eligible && ![...records.values()].some(record => record.listing_id === car.id && (!record.status || record.status === 'pending') && record.id !== Number(url.searchParams.get('auction_id'))));
    const q = (url.searchParams.get('q') || '').replace(/[۰-۹]/g, value => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(value)));
    if (q) rows = rows.filter(car => /^\d+$/.test(q) ? car.id === Number(q) : car.title.includes(q));
    const offset = Number(url.searchParams.get('cursor') || 0), link = value => root + 'candidates/?cursor=' + value;
    const body = { results: rows.slice(offset, offset + 12), next: offset + 12 < rows.length ? link(offset + 12) : null, previous: offset ? link(Math.max(0, offset - 12)) : null };
    if (holdCandidates) { holdCandidates = false; candidatesStarted(); await new Promise(resolve => { releaseCandidates = resolve; }); }
    return reply(route, body);
  }
  if (path === root && method === 'POST') {
    const body = request.postDataJSON(), key = request.headers()['idempotency-key']; writes.push({ method, path, body, key });
    if (holdWrite) { holdWrite = false; writeStarted(); await new Promise(resolve => { releaseWrite = resolve; }); }
    let record = records.get(keys.get(key));
    if (!record) { record = item(newId++, body.listing_id, body); delete record.expected_listing_updated_at; records.set(record.id, record); keys.set(key, record.id); }
    if (loseCreateReply) { loseCreateReply = false; return route.abort('failed'); }
    return reply(route, dto(record, true), 201);
  }
  const match = path.match(/\/auctions\/admin\/(\d+)\/(configuration|publish|withdraw|archive)?\/?$/);
  if (match) {
    const record = records.get(Number(match[1])), action = match[2];
    if (action === 'configuration' && method === 'GET') {
      if (failConfiguration) { failConfiguration = false; return reply(route, { detail: 'خطای آزمایشی تنظیمات' }, 503); }
      return reply(route, dto(record, true));
    }
    const body = request.postDataJSON(); writes.push({ method, path, body });
    if (action === 'configuration') Object.assign(record, body);
    if (action === 'publish') {
      if (conflictPublish) { conflictPublish = false; record.updated_at = timestamp(); return reply(route, { detail: 'مزایده پس از دریافت شما تغییر کرده است.' }, 409); }
      assert.equal(body.expected_updated_at, record.updated_at); assert.equal(body.expected_listing_updated_at, cars.get(record.listing_id).updated_at);
      record.published = true; record.first_published_at ||= timestamp();
    }
    if (action === 'withdraw') record.published = false;
    if (action === 'archive') record.status = 'cancelled';
    if (!action) {
      if (body.deposit_amount !== undefined) record.deposit_amount = body.deposit_amount;
      if (body.confirm_party === 'buyer') record.buyer_confirmed = true;
      if (body.confirm_party === 'seller') record.seller_confirmed = true;
      if (record.buyer_confirmed && record.seller_confirmed) record.status = 'completed';
    }
    record.updated_at = timestamp(); return reply(route, dto(record, true));
  }
  return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'admin', dashboardPage: 'admin-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
const panel = () => page.getByRole('region', { name: 'مدیریت مزایده‌ها', exact: true });
const row = id => panel().getByRole('article', { name: `مزایده شماره ${id}`, exact: true });
const modal = () => page.getByRole('dialog').last();
const picker = () => modal().getByRole('navigation', { name: 'صفحه‌بندی انتخاب خودرو', exact: true });
async function go() { await page.goto(base + '/dashboard/admin/auctions', { waitUntil: 'domcontentloaded', timeout: 90000 }); await row(3).waitFor(); }
async function openCreate() { await panel().getByRole('button', { name: 'ایجاد مزایده', exact: true }).click(); await modal().getByLabel('جست‌وجوی خودروی مزایده', { exact: true }).waitFor(); }
async function selectCar(id) { await modal().getByLabel('جست‌وجوی خودروی مزایده', { exact: true }).fill(String(id)); await modal().getByRole('button', { name: `انتخاب آگهی ${id}`, exact: true }).click(); }
async function money() {
  await modal().getByLabel('قیمت پایه به تومان', { exact: true }).fill('۴٬۰۰۰٬۰۰۰٬۰۰۰');
  await modal().getByLabel('گام افزایش به تومان', { exact: true }).fill('۵۰٬۰۰۰٬۰۰۰');
  await modal().getByLabel('بیعانه به تومان', { exact: true }).fill('۲۰٬۰۰۰٬۰۰۰');
}
async function dateTime(label, days, hour, minute) {
  await modal().getByRole('button', { name: `انتخاب ${label}`, exact: true }).click();
  const popover = page.locator(`[data-slot="popover-content"][aria-label="تقویم ${label}"]`), target = new Date(now + days * 86400000).toLocaleDateString('en-US', { timeZone: 'Asia/Tehran' });
  await popover.waitFor();
  for (let count = 0; !(await popover.locator(`button[data-day="${target}"]`).count()) && count < 3; count++) await popover.locator('.rdp-button_next').click();
  await popover.locator(`button[data-day="${target}"]`).click();
  await popover.getByLabel(`${label}؛ ساعت`, { exact: true }).selectOption(hour);
  await popover.getByLabel(`${label}؛ دقیقه`, { exact: true }).selectOption(minute);
  const confirm = popover.getByRole('button', { name: 'تأیید تاریخ و ساعت', exact: true }); await confirm.scrollIntoViewIfNeeded();
  const box = await confirm.boundingBox(); assert(box && box.y >= 0 && box.y + box.height <= (await page.viewportSize()).height + 1);
  await confirm.click(); await popover.waitFor({ state: 'hidden' });
}
async function schedule() { await dateTime('زمان شروع مزایده', 2, '09', '30'); await dateTime('زمان پایان مزایده', 3, '00', '05'); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await step('candidate pages replace 12 rows; server search finds a car beyond the first page', async () => {
    await go(); await openCreate(); await modal().getByRole('button', { name: 'انتخاب آگهی 4', exact: true }).waitFor();
    assert.equal(await modal().getByRole('button', { name: /^انتخاب آگهی / }).count(), 12);
    await picker().getByRole('button', { name: 'بعدی', exact: true }).click(); await modal().getByRole('button', { name: 'انتخاب آگهی 16', exact: true }).waitFor();
    assert.equal(await modal().getByRole('button', { name: 'انتخاب آگهی 4', exact: true }).count(), 0);
    await picker().getByRole('button', { name: 'قبلی', exact: true }).click(); await modal().getByRole('button', { name: 'انتخاب آگهی 4', exact: true }).waitFor();
    await selectCar(30); assert.equal(await modal().getByRole('button', { name: /^انتخاب آگهی / }).count(), 1);
    assert(requests.some(request => request.path === root + 'candidates/' && new URLSearchParams(request.query).get('q') === '30'));
    await money(); await modal().getByRole('button', { name: 'ذخیرهٔ پیش‌نویس', exact: true }).click();
    await modal().getByRole('alert').filter({ hasText: 'تاریخ و ساعت' }).waitFor(); assert.equal(writes.length, 0);
    await schedule();
  });
  await step('Tehran Jalali schedule, Persian money, uncertain retry and rapid submit create one draft', async () => {
    holdWrite = true; loseCreateReply = true; const started = new Promise(resolve => { writeStarted = resolve; });
    await modal().getByRole('button', { name: 'ذخیرهٔ پیش‌نویس', exact: true }).evaluate(button => { button.click(); button.click(); });
    await started; await page.keyboard.press('Escape'); assert.equal(await modal().count(), 1); assert.equal(writes.length, 1);
    releaseWrite(); await modal().getByRole('alert').waitFor();
    await modal().getByRole('button', { name: 'ذخیرهٔ پیش‌نویس', exact: true }).click(); await row(100).waitFor();
    assert.equal(records.size, 4); assert.equal(writes[0].key, writes[1].key); assert.equal(records.get(100).published, false);
    assert.equal(writes[0].body.start_price, '4000000000'); assert.equal(writes[0].body.min_increment, '50000000');
    const start = new Date(writes[0].body.starts_at), end = new Date(writes[0].body.ends_at), format = value => value.toLocaleTimeString('en-GB', { timeZone: 'Asia/Tehran', hour12: false });
    assert.equal(format(start), '09:30:00'); assert.equal(format(end), '00:05:00');
    assert.equal(start.toLocaleDateString('en-US', { timeZone: 'Asia/Tehran' }), new Date(now + 2 * 86400000).toLocaleDateString('en-US', { timeZone: 'Asia/Tehran' }));
    await row(100).getByRole('button', { name: 'ویرایش پیش‌نویس', exact: true }).waitFor();
  });
  await step('draft details recover from read failures and save the reviewed version', async () => {
    failConfiguration = true; await row(100).getByRole('button', { name: 'ویرایش پیش‌نویس', exact: true }).click();
    await modal().getByRole('alert').filter({ hasText: 'خطای آزمایشی تنظیمات' }).waitFor();
    await modal().getByRole('button', { name: 'دریافت دوبارهٔ پیش‌نویس', exact: true }).click();
    await modal().getByLabel('قیمت پایه به تومان', { exact: true }).fill('۴۱۰۰۰۰۰۰۰۰'); const stamp = records.get(100).updated_at;
    await modal().getByRole('button', { name: 'ذخیرهٔ پیش‌نویس', exact: true }).click(); await modal().waitFor({ state: 'hidden' });
    await row(100).waitFor(); assert.equal(writes.at(-1).body.expected_updated_at, stamp); assert.equal(records.get(100).start_price, '4100000000');
  });
  await step('publication has fresh confirmation, stale-data retry and locks terms after publishing', async () => {
    conflictPublish = true; await row(100).getByRole('button', { name: 'انتشار مزایده', exact: true }).click();
    await modal().getByRole('button', { name: 'تأیید و انتشار مزایده', exact: true }).click(); await modal().getByRole('alert').filter({ hasText: 'تغییر کرده' }).waitFor();
    assert.equal(records.get(100).published, false);
    await modal().getByRole('button', { name: 'دریافت اطلاعات تازه', exact: true }).click();
    await modal().getByRole('button', { name: 'تأیید و انتشار مزایده', exact: true }).click(); await modal().waitFor({ state: 'hidden' });
    await row(100).getByRole('button', { name: 'توقف انتشار پیش از شروع', exact: true }).waitFor();
    assert.equal(await row(100).getByRole('button', { name: 'ویرایش پیش‌نویس', exact: true }).count(), 0); assert(records.get(100).published);
  });
  await step('withdraw before start and archive an unused draft to free the car', async () => {
    await row(100).getByRole('button', { name: 'توقف انتشار پیش از شروع', exact: true }).click();
    await modal().getByRole('button', { name: 'تأیید توقف انتشار', exact: true }).click(); await modal().waitFor({ state: 'hidden' });
    await row(100).getByRole('button', { name: 'بایگانی پیش‌نویس', exact: true }).click();
    await modal().getByRole('button', { name: 'تأیید بایگانی پیش‌نویس', exact: true }).click(); await modal().waitFor({ state: 'hidden' });
    await row(100).getByText('پیش‌نویس بایگانی‌شده').waitFor();
    await openCreate(); await selectCar(30); await page.keyboard.press('Escape');
  });
  await step('existing deposit editing and buyer/seller trade confirmations still work', async () => {
    await row(2).getByRole('button', { name: 'تغییر بیعانه', exact: true }).click();
    await row(2).getByLabel('بیعانه به تومان', { exact: true }).fill('۲۵۰۰۰۰۰۰');
    await row(2).getByRole('button', { name: 'ذخیره بیعانه', exact: true }).click(); await row(2).getByRole('button', { name: 'تغییر بیعانه', exact: true }).waitFor();
    assert.equal(records.get(2).deposit_amount, '25000000');
    for (const party of ['خریدار', 'فروشنده']) {
      await row(1).getByRole('button', { name: `تأیید ${party}`, exact: true }).click(); await row(1).getByRole('button', { name: 'تأیید', exact: true }).click();
      await row(1).getByText(new RegExp(`${party} تأیید شده`)).waitFor();
    }
    assert.equal(records.get(1).status, 'completed');
  });
  await step('candidate read errors have retry and closing the form cancels an outstanding search', async () => {
    failCandidates = true; await openCreate(); await modal().getByRole('alert').filter({ hasText: 'خطای آزمایشی خودروها' }).waitFor();
    await modal().getByRole('button', { name: 'تلاش دوباره برای دریافت خودروها', exact: true }).click(); await modal().getByRole('button', { name: 'انتخاب آگهی 4', exact: true }).waitFor();
    holdCandidates = true; const started = new Promise(resolve => { candidatesStarted = resolve; });
    await modal().getByLabel('جست‌وجوی خودروی مزایده', { exact: true }).fill('35'); await started;
    const aborted = page.waitForEvent('requestfailed', request => request.url().includes('/candidates/'));
    await page.keyboard.press('Escape'); await aborted; releaseCandidates(); await modal().waitFor({ state: 'detached' });
  });
  await step('list read errors offer retry without showing a false empty state', async () => {
    failList = true; await panel().getByRole('button', { name: 'به‌روزرسانی', exact: true }).click();
    await panel().getByRole('alert').filter({ hasText: 'خطای آزمایشی فهرست' }).waitFor(); assert.equal(await panel().locator('article').count(), 0);
    await panel().getByRole('button', { name: 'تلاش دوباره برای دریافت مزایده‌ها', exact: true }).click(); await row(100).waitFor();
  });
  await step('mobile form and scrolling Persian calendar expose hour/minute and confirmation controls', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await openCreate(); await selectCar(31); await money(); await schedule();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/admin-auction-mobile.png', fullPage: true });
    await modal().getByRole('button', { name: 'ذخیرهٔ پیش‌نویس', exact: true }).click(); await row(101).waitFor(); assert.equal(records.get(101).listing_id, 31);
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/admin-auction-failure.png', fullPage: true }).catch(() => {});
  console.error('Page errors: ' + JSON.stringify(errors)); throw error;
} finally {
  releaseWrite?.(); releaseCandidates?.();
  await writeFile('artifacts/browser-audit/admin-auction-create-results.json', JSON.stringify({ api: 'synthetic UI contract only; PostgreSQL tests cover the real backend separately', results, requests, writes, errors }, null, 2));
  await browser.close();
}
