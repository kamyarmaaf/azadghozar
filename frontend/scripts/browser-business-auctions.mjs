import { pathToFileURL } from 'node:url';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/business-auctions-browser.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
for (const kind of ['gallery', 'agency']) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.route('http://localhost:8000/api/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      'access-control-allow-origin': 'http://localhost:3004', 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,OPTIONS',
    } });
    await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  await context.addInitScript(({ auth, kind }) => {
    localStorage.setItem('azadgozar-access-token', auth.access);
    localStorage.setItem('azadgozar-refresh-token', auth.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'آزمون مجموعه', role: kind, dashboardPage: `${kind}-dashboard`, avatar: 'آ' } }, version: 0 }));
  }, { auth: fixture[kind], kind });
  const page = await context.newPage(); page.setDefaultTimeout(45_000);
  page.on('pageerror', error => errors.push(error.message));
  const panel = () => page.getByRole('region', { name: 'فهرست مزایده‌های مجموعه', exact: true });
  try {
    await page.goto(`http://localhost:3004/dashboard/${kind}/auctions`, { waitUntil: 'domcontentloaded' });
    await panel().locator('article').first().waitFor();
    assert.equal(await panel().locator('article').count(), 8);
    await panel().getByRole('button', { name: 'بعدی', exact: true }).click();
    await panel().getByText('تکمیل شده', { exact: false }).waitFor();
    assert.equal(await panel().locator('article').count(), 2);
    await panel().getByText('خریدار تأیید شده · فروشنده تأیید شده', { exact: true }).waitFor();
    await panel().getByLabel('وضعیت مزایده').selectOption('active');
    await panel().getByRole('heading', { name: `تویوتا ${kind} خودروی 9` }).waitFor();
    assert.equal(await panel().locator('article').count(), 7);
    await panel().getByLabel('وضعیت مزایده').selectOption('unpublished');
    await panel().getByRole('heading', { name: `تویوتا ${kind} خودروی 0` }).waitFor();
    assert.equal(await panel().locator('article').count(), 1);
    await panel().getByRole('link', { name: 'مشاهدهٔ مزایده' }).click();
    await page.getByRole('heading', { name: `تویوتا ${kind} خودروی 0`, exact: true }).waitFor();
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await panel().locator('article').first().waitFor();
    if (kind === 'gallery') {
      await page.getByRole('button', { name: 'پیشنهادهای شخصی من', exact: true }).click();
      const personal = page.getByRole('region', { name: 'فهرست مزایده‌های شخصی', exact: true });
      await personal.getByRole('heading', { name: 'تویوتا agency خودروی 3' }).waitFor();
      assert.equal(await personal.locator('article').count(), 1);
      await page.getByRole('button', { name: 'مزایده‌های مجموعه', exact: true }).click();
      await panel().locator('article').first().waitFor();
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await panel().locator('article').first().waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await panel().getByLabel('وضعیت مزایده').selectOption('ended');
    await panel().getByText('تکمیل شده', { exact: false }).waitFor();
    assert.equal(await panel().locator('article').count(), 1);
    await page.screenshot({ path: `artifacts/browser-audit/business-auctions-${kind}-mobile.png`, fullPage: true });
    results.push({ kind, pagination: true, filter: true, privateDetail: true, confirmations: true, mobile: true, passed: true });
    console.log(`PASS ${kind} business auctions`);
  } catch (error) {
    await page.screenshot({ path: `artifacts/browser-audit/business-auctions-${kind}-failure.png`, fullPage: true });
    console.error((await page.locator('body').innerText()).slice(-5000));
    throw error;
  } finally { await context.close(); }
}
assert.deepEqual(errors, []);
await writeFile('artifacts/browser-audit/business-auctions-results.json', JSON.stringify({ results, errors }, null, 2));
await browser.close();
