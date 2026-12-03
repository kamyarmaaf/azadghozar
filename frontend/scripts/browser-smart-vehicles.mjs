import { pathToFileURL } from 'node:url';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const base = 'http://localhost:3004';
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/smart-vehicle-browser.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
// All API traffic goes to the isolated test backend, including auth hydration.
await context.route('http://localhost:8000/api/**', async route => {
  const request = route.request();
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  await route.continue({ url: request.url().replace('localhost:8000', 'localhost:8001') });
});
await context.addInitScript(fixture => {
  localStorage.setItem('azadgozar-access-token', fixture.access);
  localStorage.setItem('azadgozar-refresh-token', fixture.refresh);
  localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: fixture.id, name: 'آزمایش شناسنامه', role: 'buyer', dashboardPage: 'buyer-dashboard', avatar: 'آ' } }, version: 0 }));
}, fixture);
const page = await context.newPage(); page.setDefaultTimeout(60_000);
const results = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, run) {
  await run(); results.push({ name, passed: true }); console.log('PASS ' + name);
}
const dialog = () => page.getByRole('dialog').last();
try {
  await page.goto(base + '/smart-id', { waitUntil: 'domcontentloaded' });
  await step('create private vehicle from the real API', async () => {
    await page.getByRole('button', { name: 'ثبت خودرو', exact: true }).click();
    await dialog().getByLabel('برند خودرو').fill('تویوتا');
    await dialog().getByLabel('مدل خودرو').fill('کمری آزمایشی');
    await dialog().getByLabel(/سال ساخت/).fill('2024');
    await dialog().getByLabel(/کارکرد/).fill('42000');
    await dialog().getByRole('button', { name: 'ذخیره مشخصات' }).click();
    await dialog().getByText('مشخصات خودرو ذخیره شد.', { exact: true }).waitFor();
  });
  await step('Persian service calendar and real service history', async () => {
    await dialog().getByRole('tab', { name: 'سوابق و خدمات' }).click();
    await dialog().getByLabel('عنوان سرویس').fill('تعویض روغن');
    await dialog().getByRole('button', { name: 'انتخاب تاریخ شمسی' }).click();
    const calendar = page.getByRole('dialog').last();
    await calendar.getByRole('button', { name: /امروز|today/i }).first().click();
    await dialog().getByLabel('هزینه').fill('2500000');
    await dialog().getByLabel('توضیحات').fill('روغن و فیلتر تعویض شد.');
    await dialog().getByRole('button', { name: 'ذخیره سابقه', exact: true }).click();
    await dialog().getByText('سابقه خدمات ذخیره شد.', { exact: true }).waitFor();
    await dialog().getByText('روغن و فیلتر تعویض شد.', { exact: true }).waitFor();
  });
  await step('private document upload and authenticated download', async () => {
    await dialog().getByRole('tab', { name: 'مدارک خودرو' }).click();
    await dialog().getByLabel('عنوان مدرک').fill('کارت خودرو');
    await dialog().getByLabel('فایل', { exact: false }).setInputFiles('public/images/body-types-premium.webp');
    await dialog().getByRole('button', { name: 'بارگذاری مدرک', exact: true }).click();
    await dialog().getByText('مدرک به‌صورت خصوصی ذخیره شد.', { exact: true }).waitFor();
    const download = page.waitForEvent('download');
    await dialog().getByRole('button', { name: 'دریافت مدرک' }).click();
    assert.ok((await download).suggestedFilename().endsWith('.webp'));
  });
  await step('history, reload persistence and mobile layout', async () => {
    await dialog().getByRole('tab', { name: 'تاریخچه اطلاعات' }).click();
    await dialog().getByText('مدرک به پرونده افزوده شد', { exact: true }).waitFor();
    await dialog().getByText('سابقه خدمات ثبت شد', { exact: true }).waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'تویوتا کمری آزمایشی', exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button').filter({ has: page.getByRole('heading', { name: 'تویوتا کمری آزمایشی', exact: true }) }).click();
    await dialog().getByRole('tab', { name: 'مدارک خودرو' }).click();
    await dialog().getByRole('heading', { name: 'کارت خودرو', exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const modal = await dialog().boundingBox(); assert.ok(modal.width <= 390);
    await page.screenshot({ path: 'artifacts/browser-audit/smart-vehicle-mobile.png' });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/smart-vehicle-failure.png' });
  console.error(await page.locator('body').innerText());
  throw error;
} finally {
  await writeFile('artifacts/browser-audit/smart-vehicle-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
