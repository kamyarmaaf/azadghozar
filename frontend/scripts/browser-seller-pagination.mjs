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
const rows = () => page.locator('tbody tr').filter({ has: page.locator('button[aria-label^="ویرایش آگهی"]') });
const search = () => page.getByRole('textbox', { name: 'جستجو در آگهی‌های من' });
const next = () => page.getByRole('button', { name: 'بعدی', exact: true });
const previous = () => page.getByRole('button', { name: 'قبلی', exact: true });
const listResponse = (predicate = () => true) => page.waitForResponse(response => {
  const url = new URL(response.url());
  return url.pathname.endsWith('/catalog/listings/') && url.searchParams.get('mine') === 'true' && predicate(url.searchParams);
});
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); await page.screenshot({ path: 'artifacts/browser-audit/seller-failure.png', fullPage: true }); throw error; }
}
try {
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'networkidle', timeout: 120000 });
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-pagination-seller');
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  await page.waitForURL('**/dashboard/seller');
  await page.getByRole('tab', { name: 'آگهی‌های من', exact: true }).click();
  await step('only twenty rows and global summary for 102 real listings', async () => {
    await rows().nth(19).waitFor();
    assert.equal(await rows().count(), 20);
    await page.getByText('۱۰۲', { exact: true }).waitFor();
    await page.getByText('۲۰۹', { exact: true }).waitFor();
    assert(await previous().isDisabled());
  });
  await step('previous/next replace rows and preserve server ordering', async () => {
    const initial = await rows().first().innerText();
    const response = listResponse(params => params.get('page') === '2');
    await next().click();
    const data = await (await response).json();
    assert.equal(data.results.length, 20);
    await rows().nth(19).waitFor();
    assert.equal(await rows().count(), 20);
    assert.notEqual(await rows().first().innerText(), initial);
    await previous().click();
    await rows().filter({ hasText: 'ActiveCar' }).waitFor();
    assert.equal(await rows().first().innerText(), initial);
  });
  await step('backend search/status filters and deletion of last row fall back one page', async () => {
    await search().fill('PageCar');
    const response = listResponse(params => params.get('status') === 'pending');
    await page.getByLabel('وضعیت آگهی', { exact: true }).selectOption('pending');
    assert.equal((await (await response).json()).count, 101);
    await rows().nth(19).waitFor();
    for (let target = 2; target <= 6; target++) {
      const response = listResponse(params => params.get('page') === String(target));
      await next().click(); await response;
      await page.getByRole('navigation', { name: 'صفحه‌بندی آگهی‌های من' }).getByText(new RegExp('صفحه ' + '۰۱۲۳۴۵۶۷۸۹'[target])).waitFor();
      await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === 'قبلی')?.disabled);
    }
    assert.equal(await rows().count(), 1);
    assert(await next().isDisabled());
    page.once('dialog', dialog => dialog.accept());
    await rows().first().getByRole('button', { name: /^حذف آگهی/ }).click();
    await rows().nth(19).waitFor();
    await page.getByRole('navigation', { name: 'صفحه‌بندی آگهی‌های من' }).getByText(/صفحه ۵/).waitFor();
    assert.equal(await rows().count(), 20);
    await page.getByText('۱۰۰', { exact: true }).first().waitFor();
  });
  await step('failed filter request can retry without stale rows', async () => {
    await page.route('**/catalog/listings/?**', async route => {
      if (new URL(route.request().url()).searchParams.get('q') === 'RetryCar') {
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"temporary test outage"}' });
      } else await route.continue();
    });
    await search().fill('RetryCar');
    await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).waitFor();
    assert.equal(await rows().count(), 0);
    await page.unroute('**/catalog/listings/?**');
    await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await page.getByText('آگهی‌ای مطابق این فیلترها پیدا نشد.', { exact: true }).waitFor();
  });
  await step('leaving listings aborts a delayed request; mobile layout stays bounded', async () => {
    await page.route('**/catalog/listings/?**', async route => {
      if (new URL(route.request().url()).searchParams.get('q') === 'SlowCar') {
        await new Promise(resolve => setTimeout(resolve, 2500));
        await route.continue().catch(() => {});
      } else await route.continue();
    });
    const request = page.waitForRequest(r => new URL(r.url()).searchParams.get('q') === 'SlowCar');
    const cancelled = page.waitForEvent('requestfailed', { predicate: r => new URL(r.url()).searchParams.get('q') === 'SlowCar' });
    await search().fill('SlowCar'); await request;
    await page.getByRole('tab', { name: 'تنظیمات', exact: true }).click();
    await cancelled;
    await page.unroute('**/catalog/listings/?**');
    await page.setViewportSize({ width: 390, height: 960 });
    await page.getByRole('tab', { name: 'آگهی‌ها', exact: true }).click();
    await search().fill('PageCar');
    await rows().nth(19).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    await page.screenshot({ path: 'artifacts/browser-audit/seller-pagination-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/seller-pagination-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
