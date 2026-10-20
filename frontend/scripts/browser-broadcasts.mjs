import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const base = process.env.BROWSER_BASE_URL || 'http://localhost:3002';
assert(['http://localhost:3001', 'http://localhost:3002'].includes(base));
execFileSync('docker', ['exec', 'karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', "from django.db import connection; assert connection.settings_dict['NAME']=='karvo_test_db'"], { stdio: 'pipe' });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
await mkdir('artifacts/browser-audit', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const errors = [], results = [];
const text = 'آزمون اعلان همگانی ' + Date.now();
let broadcastId;
async function login(name, dashboard, mobile = false) {
  const context = await browser.newContext({ viewport: { width: mobile ? 390 : 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(90000);
  page.on('pageerror', error => errors.push(error.message));
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'), { timeout: 120000 });
  await page.goto(base + '/login', { waitUntil: 'networkidle', timeout: 120000 });
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-' + name);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  await page.waitForURL('**/dashboard/' + dashboard);
  return page;
}
let page;
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (page) await page.screenshot({ path: 'artifacts/browser-audit/broadcast-failure.png', fullPage: true }); throw error; }
}
try {
  page = await login('admin', 'admin');
  const keys = [];
  let first = true;
  await page.route('**/operations/notification-broadcasts/', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().postDataJSON().request_key);
    if (first) {
      first = false;
      const actual = await route.fetch();
      assert.equal(actual.status(), 202);
      broadcastId = (await actual.json()).id;
      // The real server accepted the task; simulate losing its successful reply.
      await route.fulfill({ response: actual, status: 503, json: { detail: 'آزمون قطع پاسخ پس از ثبت' } });
    } else await route.continue();
  });
  await step('admin preview, cancellation and recovery of a lost reply reuse the same broadcast', async () => {
    await page.getByRole('tab', { name: 'اعلان همگانی', exact: true }).click();
    await page.getByLabel('متن اعلان', { exact: true }).fill(text);
    await page.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).click();
    await page.getByRole('dialog').getByText(text, { exact: true }).waitFor();
    await page.getByRole('button', { name: 'انصراف', exact: true }).click();
    assert.equal(keys.length, 0);
    await page.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).click();
    await page.getByRole('button', { name: 'تأیید و ارسال به همه', exact: true }).click();
    await page.getByRole('dialog').getByRole('alert').filter({ hasText: 'آزمون قطع پاسخ پس از ثبت' }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'اعلان همگانی', exact: true }).click();
    await page.waitForFunction(value => document.querySelector('textarea')?.value === value, text);
    await page.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).click();
    await page.getByRole('button', { name: 'تأیید و ارسال به همه', exact: true }).click();
    await page.getByText('درخواست ارسال ثبت شد؛ وضعیت نهایی را در سابقه ارسال‌ها ببینید.', { exact: true }).waitFor();
    assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
  });
  await step('a real Celery worker completes delivery and admin history reports actual progress', async () => {
    const item = page.locator('article').filter({ hasText: text });
    await item.getByText(/وضعیت: تکمیل شده/).waitFor();
    await page.setViewportSize({ width: 390, height: 1000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    await page.screenshot({ path: 'artifacts/browser-audit/broadcast-admin-mobile.png', fullPage: true });
    const code = `from django.db import connection; assert connection.settings_dict['NAME']=='karvo_test_db'; import json; from apps.operations.models import NotificationBroadcast, Notification; from apps.accounts.models import User; b=NotificationBroadcast.objects.get(pk=${broadcastId}); n=Notification.objects.filter(broadcast=b); print(json.dumps({'campaigns':NotificationBroadcast.objects.filter(request_key=b.request_key).count(),'delivered':b.delivered_count,'audience':b.audience_count,'rows':n.count(),'distinct':n.values('user_id').distinct().count(),'inactive':n.filter(user__is_active=False).count(),'status':b.status}))`;
    const output = execFileSync('docker', ['exec', 'karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', code], { encoding: 'utf8' }).trim().split('\n').at(-1);
    const audit = JSON.parse(output);
    assert.equal(audit.campaigns, 1); assert.equal(audit.status, 'completed');
    assert.equal(audit.delivered, audit.audience); assert.equal(audit.rows, audit.distinct);
    assert.equal(audit.rows, audit.delivered); assert.equal(audit.inactive, 0);
  });
  await step('buyer receives the broadcast on mobile and cannot send broadcasts', async () => {
    const buyer = await login('buyer', 'buyer', true);
    await buyer.locator('button[aria-expanded]').filter({ hasText: /^اعلان‌ها/ }).click();
    await buyer.getByRole('region', { name: 'اعلان‌ها', exact: true }).getByText(text, { exact: true }).waitFor();
    const access = await buyer.evaluate(() => localStorage.getItem('azadgozar-access-token'));
    const denied = await buyer.request.post('http://localhost:8001/api/v1/operations/notification-broadcasts/', { headers: { Authorization: 'Bearer ' + access }, data: { title: 'forbidden', request_key: keys[0] } });
    assert.equal(denied.status(), 403);
    assert.equal(await buyer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    const buyerBox = await buyer.getByRole('region', { name: 'اعلان‌ها', exact: true }).boundingBox();
    assert(buyerBox.x >= 0 && buyerBox.x + buyerBox.width <= 390);
    await buyer.screenshot({ path: 'artifacts/browser-audit/broadcast-buyer-mobile.png', fullPage: true });
    await buyer.context().close();
  });
  await step('seller can access the same real broadcast from its dashboard inbox', async () => {
    const seller = await login('seller', 'seller', true);
    await seller.locator('button[aria-expanded]').filter({ hasText: /^اعلان‌ها/ }).click();
    await seller.getByRole('region', { name: 'اعلان‌ها', exact: true }).getByText(text, { exact: true }).waitFor();
    assert.equal(await seller.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    const sellerBox = await seller.getByRole('region', { name: 'اعلان‌ها', exact: true }).boundingBox();
    assert(sellerBox.x >= 0 && sellerBox.x + sellerBox.width <= 390);
    await seller.screenshot({ path: 'artifacts/browser-audit/broadcast-seller-mobile.png', fullPage: true });
    await seller.context().close();
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/broadcast-results.json', JSON.stringify({ results, errors, broadcastId }, null, 2));
  await browser.close();
}
