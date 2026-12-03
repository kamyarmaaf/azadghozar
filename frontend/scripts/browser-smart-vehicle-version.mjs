// Two real browser tabs against a shared synthetic API with intentionally stale lists.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const firstId = '12535260-e3cf-477e-8a6a-793739b7900d', secondId = 'a2588130-13ae-4adb-b2c7-0209a628378a';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const user = { id: 777775, username: 'synthetic-smart-version', display_name: 'کاربر آزمون دو تب', role: 'buyer', first_name: 'کاربر', last_name: 'آزمون', phone_number: '', profile_completed_at: new Date().toISOString(), business_access: null };
const initial = { id: firstId, brand: 'تویوتا', model: 'کمری', year: 2024, mileage: 42000, color: 'سفید', fuel: '', transmission: '', body_type: '', notes: '', version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
const other = { ...initial, id: secondId, brand: 'کیا', model: 'اسپورتیج', mileage: 1000 };
const records = new Map([[firstId, { ...initial }], [secondId, { ...other }]]);
const snapshots = [initial, other], reads = [], writes = [], errors = [], results = [];
let failNextRead = false, wrongNextRead = false, holdNextRead = false, releaseRead, readStarted;
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
await context.route('**/api/v1/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  let data = { results: [], count: 0, unread_count: 0, next: null, previous: null };
  if (path.endsWith('/auth/me/')) data = user;
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/smart-vehicles/vehicles/')) data = { results: snapshots, count: 2, next: null, previous: null };
  const match = path.match(/\/smart-vehicles\/vehicles\/([a-f0-9-]+)\/$/);
  if (match) {
    const id = match[1], record = records.get(id);
    assert(record);
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON();
      if (body.version !== record.version) {
        writes.push({ sentVersion: body.version, status: 409 });
        return route.fulfill({ status: 409, json: { detail: 'این پرونده تغییر کرده است؛ نسخهٔ تازه را دریافت کنید.', code: 'vehicle_version_conflict' }, headers: cors });
      }
      const fresh = { ...record, ...body, version: record.version + 1, updated_at: new Date().toISOString() };
      records.set(id, fresh); data = fresh; writes.push({ sentVersion: body.version, status: 200 });
    } else {
      reads.push({ id, version: record.version }); data = { ...record };
      if (failNextRead) { failNextRead = false; return route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی دریافت پرونده' }, headers: cors }); }
      if (wrongNextRead) { wrongNextRead = false; data = { ...other }; }
      if (holdNextRead) { holdNextRead = false; readStarted(); await new Promise(resolve => { releaseRead = resolve; }); }
    }
  }
  return route.fulfill({ status: 200, json: data, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {});
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access');
  localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'buyer', dashboardPage: 'buyer-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
const a = await context.newPage(), b = await context.newPage();
for (const page of [a, b]) { page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message)); }
await mkdir('artifacts/browser-audit', { recursive: true });
const dialog = page => page.getByRole('dialog').last();
const cards = page => page.locator('button').filter({ hasText: 'مشاهده و مدیریت پرونده' });
async function close(page) { if (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' }); } }
async function open(page, index = 0) { await close(page); await cards(page).nth(index).click(); await dialog(page).getByLabel(/مدل خودرو/).waitFor(); }
async function save(page) { await dialog(page).getByRole('button', { name: 'ذخیره مشخصات', exact: true }).click(); }
async function saved(page) { await dialog(page).getByText('مشخصات خودرو ذخیره شد.', { exact: true }).waitFor(); }
async function conflicted(page) { await dialog(page).getByRole('button', { name: 'دریافت نسخهٔ تازه', exact: true }).waitFor(); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
try {
  await Promise.all([a.goto(`${base}/smart-id`, { waitUntil: 'domcontentloaded', timeout: 90000 }), b.goto(`${base}/smart-id`, { waitUntil: 'domcontentloaded', timeout: 90000 })]);
  await Promise.all([open(a), open(b)]);
  await step('two tabs preserve a conflicted draft instead of overwriting the first save', async () => {
    await dialog(a).getByLabel(/کارکرد/).fill('50000'); await save(a); await saved(a);
    await dialog(b).getByLabel(/مدل خودرو/).fill('ویرایش تب دوم'); await save(b); await conflicted(b);
    assert.equal(await dialog(b).getByLabel(/مدل خودرو/).inputValue(), 'ویرایش تب دوم');
    assert.equal(await dialog(b).getByLabel(/کارکرد/).inputValue(), '42000');
    assert(await dialog(b).getByRole('button', { name: 'ذخیره مشخصات', exact: true }).isDisabled());
    assert.equal(records.get(firstId).mileage, 50000); assert.equal(records.get(firstId).model, 'کمری');
  });
  await step('closing and reopening fetches the latest version even though the list stays stale', async () => {
    const before = reads.length; await open(b); assert(reads.length > before);
    assert.equal(await dialog(b).getByLabel(/کارکرد/).inputValue(), '50000');
    await dialog(b).getByLabel(/مدل خودرو/).fill('ویرایش تب دوم'); await save(b); await saved(b);
    assert.equal(records.get(firstId).version, 3); assert.equal(records.get(firstId).mileage, 50000);
  });
  await step('explicit reload replaces the draft with the authoritative version and enables safe saving', async () => {
    await open(a); await dialog(a).getByLabel('رنگ', { exact: true }).fill('آبی'); await save(a); await saved(a);
    await dialog(b).getByLabel('توضیحات', { exact: true }).fill('پیش‌نویس ذخیره‌نشده'); await save(b); await conflicted(b);
    assert.equal(await dialog(b).getByLabel('توضیحات', { exact: true }).inputValue(), 'پیش‌نویس ذخیره‌نشده');
    await dialog(b).getByRole('button', { name: 'دریافت نسخهٔ تازه', exact: true }).click();
    await dialog(b).getByText('نسخهٔ تازه دریافت شد؛ تغییرات خود را دوباره بررسی و اعمال کنید.', { exact: true }).waitFor();
    assert.equal(await dialog(b).getByLabel('رنگ', { exact: true }).inputValue(), 'آبی');
    assert.equal(await dialog(b).getByLabel('توضیحات', { exact: true }).inputValue(), '');
    await dialog(b).getByLabel('توضیحات', { exact: true }).fill('توضیح بازبینی‌شده'); await save(b); await saved(b);
    assert.equal(records.get(firstId).color, 'آبی'); assert.equal(records.get(firstId).version, 5);
  });
  await step('failed or mismatched detail responses do not expose a stale editable form', async () => {
    await close(b); failNextRead = true; const count = writes.length; await cards(b).first().click();
    await dialog(b).getByRole('alert').filter({ hasText: 'خطای آزمایشی دریافت پرونده' }).waitFor();
    assert.equal(await dialog(b).getByLabel(/مدل خودرو/).count(), 0);
    assert.equal(await dialog(b).getByRole('button', { name: 'ذخیره مشخصات', exact: true }).count(), 0); assert.equal(writes.length, count);
    await dialog(b).getByRole('button', { name: 'تلاش دوباره برای دریافت پرونده', exact: true }).click();
    assert.equal(await dialog(b).getByLabel('رنگ', { exact: true }).inputValue(), 'آبی');
    await close(b); wrongNextRead = true; await cards(b).first().click();
    await dialog(b).getByRole('alert').filter({ hasText: 'پاسخ پرونده معتبر نیست' }).waitFor();
    assert.equal(await dialog(b).getByLabel(/مدل خودرو/).count(), 0);
  });
  await step('closing a pending read cancels it and its late reply cannot replace another vehicle', async () => {
    await close(b); const pending = new Promise(resolve => { readStarted = resolve; }); holdNextRead = true;
    await cards(b).first().click(); await pending;
    await dialog(b).getByText('در حال دریافت آخرین اطلاعات خودرو…', { exact: true }).waitFor();
    assert.equal(await dialog(b).getByLabel(/مدل خودرو/).count(), 0);
    await close(b); await open(b, 1); releaseRead();
    await b.waitForTimeout(150);
    assert.equal(await dialog(b).getByLabel(/مدل خودرو/).inputValue(), 'اسپورتیج');
    assert.equal(await dialog(b).getByLabel(/کارکرد/).inputValue(), '1000');
  });
  await step('mobile reopening shows current data with no horizontal overflow', async () => {
    await b.setViewportSize({ width: 390, height: 844 }); await open(b);
    assert.equal(await dialog(b).getByLabel(/مدل خودرو/).inputValue(), 'ویرایش تب دوم');
    assert.equal(await dialog(b).getByLabel('رنگ', { exact: true }).inputValue(), 'آبی');
    assert(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await b.screenshot({ path: 'artifacts/browser-audit/smart-vehicle-version-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await b.screenshot({ path: 'artifacts/browser-audit/smart-vehicle-version-failure.png', fullPage: true }).catch(() => {});
  console.error(`Page errors: ${JSON.stringify(errors)}`); throw error;
} finally {
  releaseRead?.();
  await writeFile('artifacts/browser-audit/smart-vehicle-version-results.json', JSON.stringify({ api: 'synthetic; two tabs with stale list snapshots', results, reads, writes, errors }, null, 2));
  await browser.close();
}
