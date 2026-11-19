import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1', out = 'artifacts/listing-alerts';
await mkdir(out, { recursive: true });
const run = String(Date.now()), results = [], errors = [];
let fixture, browser, buyer, seller, admin, current, alertId;
function control(action, id) {
  const args = ['exec', '-e', 'ALERT_JOURNEY_RUN=' + run, '-e', 'ALERT_JOURNEY_ACTION=' + action];
  if (id) args.push('-e', 'ALERT_JOURNEY_LISTING=' + id);
  args.push('karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', "exec(open('tests/browser_listing_alerts_fixture.py',encoding='utf-8').read())");
  return JSON.parse(execFileSync('docker', args, { encoding: 'utf8', timeout: 45000 }).trim().split(/\r?\n/).at(-1));
}
async function save() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, run, alertId }, null, 2)); }
async function step(name, fn) {
  try { await fn(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (current) { await current.page.screenshot({ path: out + '/failure.png', fullPage: true }); console.log((await current.page.locator('main').first().innerText()).slice(-2200)); } throw error; }
  finally { await save(); }
}
async function credentials(role) {
  const response = await fetch(api + '/auth/login/password/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: fixture.users[role].username, password: 'Browser-Fixture-2026!' }) });
  assert.equal(response.status, 200); return { Authorization: 'Bearer ' + (await response.json()).access };
}
async function login(role, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', e => errors.push(e.message));
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' }); assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill(fixture.users[role].username);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click(); const response = await pending; assert.equal(response.status(), 200);
  const data = await response.json(); await page.waitForURL('**/dashboard/' + role); return { page, context, headers: { Authorization: 'Bearer ' + data.access } };
}
async function approve(key) {
  const response = await buyer.page.request.post(`${api}/catalog/listings/${fixture.listings[key]}/approve/`, { headers: admin, data: { campaign: 'regular' } }); assert.equal(response.status(), 200, await response.text());
}
async function completed(key) {
  for (let attempt = 0; attempt < 5; attempt++) { if (control('status', fixture.listings[key]).completed) return; await buyer.page.waitForTimeout(1000); }
  throw new Error('Alert worker did not complete ' + key);
}
async function notices(user) { return (await user.page.request.get(api + '/operations/notifications/', { headers: user.headers })).json(); }
const card = () => buyer.page.locator(`[data-alert-id="${alertId}"]`);
try {
  fixture = control('seed'); browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
  buyer = await login('buyer', 390); seller = await login('seller', 1440); admin = await credentials('admin');
  await step('buyer saves a 4 billion Toyota alert; lost response retries once and settings remain private', async () => {
    current = buyer; const page = buyer.page; await page.goto(base + '/alerts', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'هشدار جدید', exact: true }).click(); const dialog = page.getByRole('dialog');
    await dialog.getByLabel('نام هشدار', { exact: true }).fill('تویوتا تا چهار میلیارد');
    await dialog.getByLabel('سقف قیمت (تومان)', { exact: true }).fill('۴۰۰۰۰۰۰۰۰۰');
    await dialog.getByLabel('برند خودرو', { exact: true }).fill('Toyota');
    await page.route('**/operations/listing-alerts/', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      const saved = await route.fetch(); assert.equal(saved.status(), 201); alertId = (await saved.json()).id;
      await route.fulfill({ status: 503, json: { detail: 'پاسخ ذخیره هشدار گم شد' } });
    });
    await dialog.getByRole('button', { name: 'ذخیره هشدار', exact: true }).click(); await dialog.getByRole('alert').waitFor();
    assert.equal(await dialog.getByLabel('سقف قیمت (تومان)', { exact: true }).inputValue(), '4000000000'); await page.unroute('**/operations/listing-alerts/');
    const pending = page.waitForResponse(r => r.url().endsWith('/listing-alerts/') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'ذخیره هشدار', exact: true }).evaluate(el => { el.click(); el.click(); }); assert.equal((await pending).status(), 200);
    await card().waitFor(); await page.reload({ waitUntil: 'domcontentloaded' }); await card().getByText('تویوتا تا چهار میلیارد', { exact: true }).waitFor();
    const own = await page.request.get(api + '/operations/listing-alerts/', { headers: buyer.headers }); assert.equal((await own.json()).count, 1);
    const hidden = await page.request.get(api + '/operations/listing-alerts/', { headers: admin }); assert.equal((await hidden.json()).count, 0);
    const forbidden = await page.request.patch(`${api}/operations/listing-alerts/${alertId}/`, { headers: admin, data: { enabled: false } }); assert.equal(forbidden.status(), 404);
    await completed('old'); assert.equal((await notices(buyer)).count, 0);
    for (const width of [320, 390, 1440]) { await page.setViewportSize({ width, height: 900 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); if (width !== 320) await page.screenshot({ path: `${out}/alerts-${width}.png`, fullPage: true }); }
  });
  await step('real publication worker sends only matching new listings and notification opens the real vehicle', async () => {
    await approve('match'); await approve('expensive'); await approve('other');
    for (const key of ['match', 'expensive', 'other']) await completed(key);
    const data = await notices(buyer); assert.equal(data.count, 1); assert.equal(data.results[0].listing_id, fixture.listings.match);
    current = buyer; const page = buyer.page; await page.goto(base + '/dashboard/buyer/notifications', { waitUntil: 'domcontentloaded' });
    await page.locator('article').filter({ hasText: 'خودروی مطابق هشدار شما' }).getByRole('button', { name: /مشاهده جزئیات/ }).click();
    const dialog = page.getByRole('dialog', { name: 'جزئیات اعلان' }); const link = dialog.getByRole('link', { name: 'مشاهده آگهی خودرو', exact: true });
    await link.waitFor(); assert.equal(await link.getAttribute('href'), '/cars/' + fixture.listings.match); await link.click();
    await page.waitForURL('**/cars/' + fixture.listings.match); await page.getByRole('heading', { name: /Camry AlertJourney/ }).waitFor();
  });
  await step('pause stops alerts; editing and resuming apply only to future matching publications', async () => {
    const page = buyer.page; await page.goto(base + '/alerts', { waitUntil: 'domcontentloaded' });
    let pending = page.waitForResponse(r => r.url().endsWith(`/listing-alerts/${alertId}/`) && r.request().method() === 'PATCH');
    await card().getByRole('button', { name: 'توقف', exact: true }).click(); await pending; await card().getByText('متوقف', { exact: true }).waitFor();
    await approve('paused'); await completed('paused'); assert.equal((await notices(buyer)).count, 1);
    await card().getByRole('button', { name: 'ویرایش', exact: true }).click(); const dialog = page.getByRole('dialog');
    await dialog.getByLabel('سقف قیمت (تومان)', { exact: true }).fill('۳۰۰۰۰۰۰۰۰۰');
    pending = page.waitForResponse(r => r.url().endsWith(`/listing-alerts/${alertId}/`) && r.request().method() === 'PATCH');
    await dialog.getByRole('button', { name: 'ذخیره هشدار', exact: true }).click(); await pending;
    pending = page.waitForResponse(r => r.url().endsWith(`/listing-alerts/${alertId}/`) && r.request().method() === 'PATCH');
    await card().getByRole('button', { name: 'فعال‌کردن', exact: true }).click(); await pending;
    await approve('edited_out'); await approve('edited_in'); await completed('edited_out'); await completed('edited_in');
    assert.equal((await notices(buyer)).count, 2);
  });
  await step('non-buyer roles can save alerts and deletion preserves previous notifications', async () => {
    current = seller; const page = seller.page; await page.goto(base + '/alerts', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'هشدار جدید', exact: true }).click(); const dialog = page.getByRole('dialog');
    await dialog.getByLabel('نام هشدار', { exact: true }).fill('برند دلخواه فروشنده'); await dialog.getByLabel('برند خودرو', { exact: true }).fill('BMW');
    const created = page.waitForResponse(r => r.url().endsWith('/listing-alerts/') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'ذخیره هشدار', exact: true }).click(); assert.equal((await created).status(), 201);
    await page.getByRole('heading', { name: 'برند دلخواه فروشنده', exact: true }).waitFor();
    current = buyer; await buyer.page.goto(base + '/alerts', { waitUntil: 'domcontentloaded' }); await card().getByRole('button', { name: 'حذف', exact: true }).click();
    const deleted = buyer.page.waitForResponse(r => r.url().endsWith(`/listing-alerts/${alertId}/`) && r.request().method() === 'DELETE');
    await buyer.page.getByRole('alertdialog').getByRole('button', { name: 'حذف هشدار', exact: true }).click(); assert.equal((await deleted).status(), 204);
    await card().waitFor({ state: 'hidden' }); assert.equal((await notices(buyer)).count, 2); assert.deepEqual(errors, []);
  });
} finally { await save(); if (browser) await browser.close(); if (fixture) console.log('CLEANUP ' + JSON.stringify(control('cleanup'))); }
