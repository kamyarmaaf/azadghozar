import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const base = process.env.BROWSER_BASE_URL || 'http://localhost:3000';
const output = fileURLToPath(new URL('../artifacts/header/', import.meta.url)); await mkdir(output, { recursive: true });
const results = [], errors = [];
try {
 for (const width of process.env.HEADER_AUTH_TEST === '1' ? [] : [1440, 1280, 1024, 768, 390, 320]) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/', { waitUntil: 'networkidle', timeout: 90000 });
  const header = page.locator('header'); await header.getByRole('button', { name: 'صفحه اصلی آزادگذر', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  await header.screenshot({ path: output + width + '-header.png' });
  if (width >= 1280) {
    const nav = header.getByRole('navigation', { name: 'ناوبری اصلی', exact: true });
    assert.equal(await nav.getByRole('button').count(), 6);
    const bounds = await nav.boundingBox(); assert.ok(Math.abs(bounds.x + bounds.width / 2 - width / 2) <= 1);
    await nav.getByRole('button', { name: 'خرید خودرو', exact: true }).click();
    await page.getByRole('menuitem', { name: 'نمایندگی‌ها', exact: true }).waitFor();
    await page.screenshot({ path: output + width + '-buy-menu.png' });
    const response = page.waitForResponse(response => response.url().includes('/catalog/listings/') && new URL(response.url()).searchParams.get('plate_type') === 'temporary_import');
    await page.getByRole('menuitem', { name: 'خودروهای گذر موقت', exact: true }).click(); assert.equal((await response).status(), 200);
    await page.waitForURL(url => url.pathname === '/cars' && url.searchParams.get('plateType') === 'temporary-import');
    await nav.getByRole('button', { name: 'خرید خودرو', exact: true }).click(); await page.getByRole('menuitem', { name: 'مقایسه خودروها', exact: true }).click(); await page.waitForURL('**/compare');
  } else {
    const logo = await header.getByRole('button', { name: 'صفحه اصلی آزادگذر', exact: true }).boundingBox(); assert.ok(Math.abs(logo.x + logo.width / 2 - width / 2) <= 1);
    await header.getByRole('button', { name: 'باز کردن منو', exact: true }).click();
    const drawer = page.getByRole('dialog'); await drawer.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await drawer.getByRole('button', { name: 'خرید خودرو', exact: true }).click();
    assert.equal(await drawer.getByRole('button', { name: 'خرید خودرو', exact: true }).getAttribute('aria-expanded'), 'true');
    await page.screenshot({ path: output + width + '-mobile-menu.png' });
    const response = page.waitForResponse(response => response.url().includes('/catalog/listings/') && new URL(response.url()).searchParams.get('plate_type') === 'free_zone');
    await drawer.getByRole('button', { name: 'خودروهای پلاک منطقه', exact: true }).click(); assert.equal((await response).status(), 200);
    await drawer.waitFor({ state: 'hidden' });
    await page.waitForURL(url => url.pathname === '/cars' && url.searchParams.get('plateType') === 'free-zone');
    await header.getByRole('button', { name: 'ورود و ثبت‌نام', exact: true }).click(); await page.waitForURL('**/login');
  }
  results.push({ width, passed: true }); console.log('PASS header layout and real navigation ' + width); await context.close();
 }
 if (process.env.HEADER_AUTH_TEST === '1') {
  assert.ok(['http://localhost:3001', 'http://localhost:3002'].includes(base), 'Fixture login is restricted to the isolated frontend');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
  const configuration = page.waitForResponse(response => response.url().includes('/operations/public/'));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  assert.equal(new URL((await configuration).url()).origin, 'http://localhost:8001', 'Fixture login must use the isolated test API');
  await page.goto(base + '/login', { waitUntil: 'networkidle' });
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-buyer'); await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click(); await page.waitForURL('**/dashboard/buyer');
  const header = page.locator('header'); await header.getByRole('button', { name: /^حساب کاربری / }).click();
  await page.getByRole('menuitem', { name: 'داشبورد', exact: true }).waitFor(); await page.screenshot({ path: output + 'account-desktop.png' });
  await page.getByRole('menuitem', { name: 'مقایسه خودروها', exact: false }).click(); await page.waitForURL('**/compare');
  await page.setViewportSize({ width: 390, height: 900 });
  await header.getByRole('button', { name: 'حساب کاربری', exact: true }).click(); await page.waitForURL('**/dashboard/buyer');
  await header.getByRole('button', { name: 'باز کردن منو', exact: true }).click(); const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'داشبورد', exact: true }).waitFor(); await page.screenshot({ path: output + 'account-mobile.png' });
  await drawer.getByRole('button', { name: 'خروج از حساب', exact: true }).click(); await drawer.waitFor({ state: 'hidden' });
  await header.getByRole('button', { name: 'ورود و ثبت‌نام', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('azadgozar-access-token')), null);
  results.push({ name: 'real login, account navigation and mobile logout', passed: true }); console.log('PASS real header account flow'); await context.close();
 }
 assert.deepEqual(errors, []);
} finally { await writeFile(output + (process.env.HEADER_AUTH_TEST ? 'auth-results.json' : 'results.json'), JSON.stringify({ results, errors }, null, 2)); await browser.close(); }
