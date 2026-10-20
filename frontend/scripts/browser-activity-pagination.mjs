import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const base = process.env.BROWSER_BASE_URL || 'http://localhost:3002';
assert(['http://localhost:3001', 'http://localhost:3002'].includes(base));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
await mkdir('artifacts/browser-audit', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
page.setDefaultTimeout(90000);
const results = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
const notices = () => page.getByRole('region', { name: 'اعلان‌ها', exact: true });
const history = () => page.getByRole('region', { name: 'تاریخچه بازدید', exact: true });
const toggle = () => page.locator('button[aria-expanded]').filter({ hasText: /^اعلان‌ها/ });
const historyTab = () => page.getByRole('tab', { name: 'تاریخچه', exact: true });
const savedTab = () => page.getByRole('tab', { name: /^(آگهی‌های )?ذخیره شده$/ });
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); await page.screenshot({ path: 'artifacts/browser-audit/activity-failure.png', fullPage: true }); throw error; }
}
async function delayPage(resource) {
  await page.route(`**/operations/${resource}/?page=2`, async route => {
    await new Promise(resolve => setTimeout(resolve, 2000));
    await route.continue().catch(() => {});
  });
  return {
    requested: page.waitForRequest(r => r.url().includes(`/operations/${resource}/?page=2`)),
    cancelled: page.waitForEvent('requestfailed', { predicate: r => r.url().includes(`/operations/${resource}/?page=2`) }),
  };
}
try {
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'), { timeout: 120000 });
  await page.goto(base + '/login', { waitUntil: 'networkidle', timeout: 120000 });
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-activity-buyer');
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  await page.waitForURL('**/dashboard/buyer');
  await step('notifications replace 20 rows with five; read state and real counter persist', async () => {
    await toggle().click();
    await notices().locator('article').nth(19).waitFor();
    assert.equal(await notices().locator('article').count(), 20);
    await notices().getByRole('button', { name: 'بعدی', exact: true }).click();
    await notices().locator('article').nth(4).waitFor();
    assert.equal(await notices().locator('article').count(), 5);
    await notices().getByRole('button', { name: 'خواندم', exact: true }).first().click();
    await page.getByLabel('اعلان خوانده‌نشده').filter({ hasText: '۲۴' }).waitFor();
    await notices().getByRole('button', { name: 'خواندن این صفحه و قدیمی‌ترها', exact: true }).click();
    await page.getByLabel('اعلان خوانده‌نشده').filter({ hasText: '۲۰' }).waitFor();
    assert.equal(await notices().getByRole('button', { name: 'خواندم', exact: true }).count(), 0);
    await notices().getByRole('button', { name: 'قبلی', exact: true }).click();
    await notices().locator('article').nth(19).waitFor();
    assert.equal(await notices().locator('article').count(), 20);
    await page.screenshot({ path: 'artifacts/browser-audit/notifications-desktop.png', fullPage: true });
  });
  await step('closing notifications cancels a delayed page and reopening starts at page one', async () => {
    const pending = await delayPage('notifications');
    await notices().getByRole('button', { name: 'بعدی', exact: true }).click(); await pending.requested;
    await toggle().click(); await pending.cancelled;
    await page.unroute('**/operations/notifications/?page=2');
    await toggle().click();
    await notices().locator('article').nth(19).waitFor();
    assert(await notices().getByRole('button', { name: 'قبلی', exact: true }).isDisabled());
    await toggle().click();
  });
  await step('history previous and next replace cards rather than accumulating them', async () => {
    await historyTab().click();
    await history().getByRole('heading', { level: 3 }).nth(19).waitFor();
    assert.equal(await history().getByRole('heading', { level: 3 }).count(), 20);
    const first = await history().getByRole('heading', { level: 3 }).first().innerText();
    await history().getByRole('button', { name: 'بعدی', exact: true }).click();
    await history().getByRole('heading', { level: 3 }).nth(4).waitFor();
    assert.equal(await history().getByRole('heading', { level: 3 }).count(), 5);
    assert.notEqual(await history().getByRole('heading', { level: 3 }).first().innerText(), first);
    await history().getByRole('button', { name: 'قبلی', exact: true }).click();
    await history().getByRole('heading', { level: 3 }).nth(19).waitFor();
    assert.equal(await history().getByRole('heading', { level: 3 }).first().innerText(), first);
  });
  await step('history cancels when its tab closes and retries a failed next page', async () => {
    const pending = await delayPage('history');
    await history().getByRole('button', { name: 'بعدی', exact: true }).click(); await pending.requested;
    await savedTab().click(); await pending.cancelled;
    await page.unroute('**/operations/history/?page=2');
    await historyTab().click();
    await history().getByRole('heading', { level: 3 }).nth(19).waitFor();
    await page.route('**/operations/history/?page=2', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"temporary test outage"}' }));
    await history().getByRole('button', { name: 'بعدی', exact: true }).click();
    await history().getByRole('button', { name: 'تلاش دوباره', exact: true }).waitFor();
    await page.unroute('**/operations/history/?page=2');
    await history().getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await history().getByRole('heading', { level: 3 }).nth(4).waitFor();
    assert.equal(await history().getByRole('heading', { level: 3 }).count(), 5);
  });
  await step('mobile pagination and clearing history from page two reset to page one', async () => {
    await page.setViewportSize({ width: 390, height: 960 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    await page.screenshot({ path: 'artifacts/browser-audit/history-mobile.png', fullPage: true });
    const cleared = page.waitForResponse(r => r.url().includes('/operations/history/clear/') && r.request().method() === 'DELETE');
    await history().getByRole('button', { name: 'پاک کردن تاریخچه', exact: true }).click();
    assert.equal((await cleared).status(), 204);
    await history().getByText('هنوز بازدیدی ثبت نشده است.', { exact: true }).waitFor();
    assert(await history().getByRole('button', { name: 'قبلی', exact: true }).isDisabled());
    assert(await history().getByRole('button', { name: 'بعدی', exact: true }).isDisabled());
    await page.reload({ waitUntil: 'networkidle' });
    await historyTab().click();
    await history().getByText('هنوز بازدیدی ثبت نشده است.', { exact: true }).waitFor();
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/activity-pagination-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
