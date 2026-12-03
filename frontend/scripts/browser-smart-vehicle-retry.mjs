// Simulate a server commit followed by a lost HTTP response. All APIs are local mocks.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const user = { id: 777774, username: 'synthetic-smart-retry', display_name: 'کاربر آزمون تلاش مجدد', role: 'buyer', first_name: 'کاربر', last_name: 'آزمون', phone_number: '', profile_completed_at: new Date().toISOString(), business_access: null };
const records = new Map(), attempts = [], results = [], errors = [];
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
let loseNextResponse = false, holdNext = false, release, started;
await context.route('**/api/v1/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  let data = { results: [], count: 0, unread_count: 0, next: null, previous: null }, status = 200;
  if (path.endsWith('/auth/me/')) data = user;
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/smart-vehicles/vehicles/')) {
    if (req.method() === 'POST') {
      const key = req.headers()['idempotency-key'], body = req.postDataJSON();
      assert(key); const prior = records.get(key);
      attempts.push({ key, model: body.model });
      if (prior && JSON.stringify(prior.input) !== JSON.stringify(body)) return route.fulfill({ status: 409, json: { detail: 'شناسه برای اطلاعات متفاوت استفاده شده است.', code: 'vehicle_creation_conflict' }, headers: cors });
      if (!prior) records.set(key, { input: body, result: { ...body, id: randomUUID(), version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } });
      data = records.get(key).result; status = prior ? 200 : 201;
      if (loseNextResponse) { loseNextResponse = false; return route.abort('failed'); }
      if (holdNext) { holdNext = false; started(); await new Promise(resolve => { release = resolve; }); }
    } else data = { results: [...records.values()].map(item => item.result), count: records.size, next: null, previous: null };
  }
  return route.fulfill({ status, json: data, headers: cors });
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access');
  localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'buyer', dashboardPage: 'buyer-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
const page = await context.newPage(); page.setDefaultTimeout(45000);
page.on('pageerror', error => errors.push(error.message));
const dialog = () => page.getByRole('dialog').last();
await mkdir('artifacts/browser-audit', { recursive: true });
async function fresh(model = 'خودروی الف') {
  if (await page.getByRole('dialog').count()) { await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' }); }
  await page.getByRole('button', { name: 'ثبت خودرو', exact: true }).click();
  await dialog().getByLabel(/برند خودرو/).fill('تویوتا');
  await dialog().getByLabel(/مدل خودرو/).fill(model);
  await dialog().getByLabel(/سال ساخت/).fill('2024');
  await dialog().getByLabel(/کارکرد/).fill('42000');
}
async function save() { await dialog().getByRole('button', { name: 'ذخیره مشخصات', exact: true }).click(); }
async function lost() { loseNextResponse = true; await save(); await dialog().getByRole('alert').waitFor(); }
async function saved() { await dialog().getByText('مشخصات خودرو ذخیره شد.', { exact: true }).waitFor(); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
try {
  await page.goto(`${base}/smart-id`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await step('unchanged form retries a committed request after its response is lost', async () => {
    await fresh(); await lost(); const firstKey = attempts.at(-1).key;
    assert.equal(records.size, 1); await save(); await saved();
    assert.equal(attempts.at(-1).key, firstKey); assert.equal(records.size, 1);
    assert.equal(await dialog().getByLabel(/مدل خودرو/).inputValue(), 'خودروی الف');
  });
  await step('explicit new registration can create an identical vehicle with a new key', async () => {
    const previous = attempts.at(-1).key; await fresh(); await save(); await saved();
    assert.notEqual(attempts.at(-1).key, previous); assert.equal(records.size, 2);
  });
  await step('editing a form after a lost response creates the changed car and never opens the old one', async () => {
    await fresh(); await lost(); const previous = attempts.at(-1).key;
    await dialog().getByLabel(/مدل خودرو/).fill('خودروی ب'); await save(); await saved();
    assert.notEqual(attempts.at(-1).key, previous); assert.equal(records.size, 4);
    assert.equal(await dialog().getByLabel(/مدل خودرو/).inputValue(), 'خودروی ب');
  });
  await step('A to B to A retries both uncertain requests without creating a third car', async () => {
    await fresh(); await lost(); const a = attempts.at(-1).key;
    await dialog().getByLabel(/مدل خودرو/).fill('خودروی ب'); await lost(); const b = attempts.at(-1).key;
    assert.notEqual(a, b); assert.equal(records.size, 6);
    await dialog().getByLabel(/مدل خودرو/).fill('خودروی الف'); await save(); await saved();
    assert.equal(attempts.at(-1).key, a); assert.equal(records.size, 6);
    assert.equal(await dialog().getByLabel(/مدل خودرو/).inputValue(), 'خودروی الف');
  });
  await step('mobile rapid submits send only one mutation and preserve a usable form', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await fresh('خودروی موبایل');
    const before = attempts.length; const pending = new Promise(resolve => { started = resolve; }); holdNext = true;
    await dialog().locator('form').first().evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await pending; assert.equal(attempts.length, before + 1);
    assert(await dialog().getByLabel(/مدل خودرو/).isDisabled());
    await page.keyboard.press('Escape'); assert(await dialog().isVisible());
    release(); await saved();
    assert.equal(records.size, 7); assert(await dialog().getByLabel(/مدل خودرو/).isEnabled());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/smart-vehicle-retry-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/smart-vehicle-retry-failure.png', fullPage: true }).catch(() => {});
  console.error(`Page errors: ${JSON.stringify(errors)}`); throw error;
} finally {
  release?.();
  await writeFile('artifacts/browser-audit/smart-vehicle-retry-results.json', JSON.stringify({ api: 'synthetic; responses deliberately dropped after mock commit', results, attemptCount: attempts.length, createdRecords: records.size, errors }, null, 2));
  await browser.close();
}
