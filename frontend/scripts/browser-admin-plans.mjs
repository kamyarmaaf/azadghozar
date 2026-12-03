import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/admin-plans-browser.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const base = 'http://localhost:3002';
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
await context.route('http://localhost:8000/**', async route => {
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,OPTIONS' } });
  await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
});
await context.addInitScript(auth => {
  localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
  localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'مدیر آزمون', role: 'admin', dashboardPage: 'admin-dashboard', avatar: 'م' } }, version: 0 }));
}, fixture.admin);
const page = await context.newPage(); page.setDefaultTimeout(60_000);
const errors = [], results = []; page.on('pageerror', error => errors.push(error.message));
const panel = page.getByRole('region', { name: 'مدیریت پلن‌ها و خریدها', exact: true });
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, action) {
  try { await action(); results.push({ name, passed: true }); console.log('PASS '+name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); await page.screenshot({ path: 'artifacts/browser-audit/admin-plans-failure.png', fullPage: true }); console.error((await page.locator('main').innerText().catch(() => page.locator('body').innerText())).slice(-3000)); throw error; }
  finally { await writeFile('artifacts/browser-audit/admin-plans-results.json', JSON.stringify({ results, errors }, null, 2)); }
}
try {
  await step('paid plans: bounded pages, server search and active filter', async () => {
    await page.goto(base+'/dashboard/admin/plans', { waitUntil: 'domcontentloaded' });
    await panel.getByRole('heading', { name: 'پلن‌ها و خریدها', exact: true }).waitFor();
    const filtered = page.waitForResponse(r => r.url().includes('/businesses/admin/plans/') && new URL(r.url()).searchParams.get('q') === 'گالری آزمون مدیریت پلن');
    await panel.getByLabel('جست‌وجوی پلن‌ها و خریدها').fill('گالری آزمون مدیریت پلن');
    await filtered;
    await panel.locator('article').first().waitFor();
    assert.equal(await panel.locator('article').count(), 25);
    await panel.getByRole('button', { name: 'بعدی', exact: true }).click();
    await panel.getByRole('button', { name: 'قبلی', exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="مدیریت پلن‌ها و خریدها"] article').length === 5);
    await panel.getByLabel('وضعیت پلن', { exact: true }).selectOption('active');
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="مدیریت پلن‌ها و خریدها"] article').length === 1);
    await panel.getByText('آگهی باقی‌مانده: ۲۴ از ۲۵', { exact: false }).waitFor();
  });
  await step('details: current quota, replacement links and paid receipt', async () => {
    await panel.getByRole('button', { name: /^جزئیات پلن/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^پلن قبلی/ }).waitFor();
    await dialog.getByRole('button', { name: 'خریدهای مرتبط', exact: true }).click();
    await dialog.getByText('از اعتبار اولیه: ۲۱٬۰۰۰٬۰۰۰ تومان', { exact: false }).first().waitFor();
    await dialog.getByRole('button', { name: /^پلن قبلی/ }).click();
    await dialog.getByRole('button', { name: /^پلن جایگزین/ }).waitFor();
    await dialog.getByRole('button', { name: /^پلن جایگزین/ }).click();
    await dialog.getByRole('button', { name: /^پلن قبلی/ }).waitFor();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await panel.getByRole('button', { name: 'خریدهای موفق', exact: true }).click();
    assert.equal(await panel.getByLabel('جست‌وجوی پلن‌ها و خریدها').inputValue(), '');
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="مدیریت پلن‌ها و خریدها"] article').length === 2);
    await panel.getByRole('button', { name: 'دوره‌های رایگان', exact: true }).click();
    assert.equal(await panel.getByLabel('جست‌وجوی پلن‌ها و خریدها').inputValue(), '');
    await panel.getByText('رایگان · ۱ ماهه · ۰ تومان', { exact: true }).first().waitFor();
  });
  await step('global search: real user popup, listing navigation and sections', async () => {
    const input = page.getByRole('searchbox', { name: 'جست‌وجوی کاربران، آگهی‌ها و بخش‌های پنل', exact: true });
    await input.fill('مدیریت اشتراک آزمایشی');
    const search = page.getByRole('region', { name: 'نتایج جست‌وجوی مدیر' });
    await search.getByRole('button').filter({ hasText: 'مدیریت اشتراک آزمایشی' }).first().click();
    await page.getByRole('dialog').getByRole('heading', { name: 'اطلاعات کاربر', exact: true }).waitFor();
    await page.getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click();
    await input.fill('خودروی جستجوی مدیریت پلن');
    await search.getByRole('button').filter({ hasText: 'خودروی جستجوی مدیریت پلن' }).click();
    await page.waitForURL(`**/cars/${fixture.listing_id}`);
    await page.goto(base+'/dashboard/admin/plans', { waitUntil: 'domcontentloaded' });
    await page.getByRole('searchbox').fill('پلن‌ها');
    await page.getByRole('region', { name: 'نتایج جست‌وجوی مدیر' }).getByRole('button', { name: 'پلن‌ها و خریدها', exact: true }).click();
    await panel.getByRole('heading', { name: 'پلن‌ها و خریدها', exact: true }).waitFor();
  });
  await step('mobile: filters, details and no horizontal overflow', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.getByLabel('وضعیت پلن').selectOption('active');
    await panel.getByRole('button', { name: /^جزئیات پلن/ }).first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await page.screenshot({ path: 'artifacts/browser-audit/admin-plans-mobile.png' });
    await panel.getByRole('button', { name: /^جزئیات پلن/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /^پلن قبلی/ }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await page.screenshot({ path: 'artifacts/browser-audit/admin-plan-detail-mobile.png' });
  });
  assert.deepEqual(errors, []);
} finally { await writeFile('artifacts/browser-audit/admin-plans-results.json', JSON.stringify({ results, errors }, null, 2)); await browser.close(); }
