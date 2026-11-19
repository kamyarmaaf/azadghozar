import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const base = process.env.BROWSER_BASE_URL || 'http://localhost:3002';
assert.equal(base, 'http://localhost:3002');
const fixture = execFileSync('docker', ['exec', 'karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', 'import tests.browser_newsletter_seed'], { encoding: 'utf8' }).trim().split('\n').at(-1);
const { token } = JSON.parse(fixture);
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage(); page.setDefaultTimeout(90000);
page.on('pageerror', e => errors.push(e.message));
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
try {
  await page.goto(base + '/login', { waitUntil: 'networkidle', timeout: 120000 });
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-admin');
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  await page.waitForURL('**/dashboard/admin');
  await page.getByRole('tab', { name: 'خبرنامه ایمیلی', exact: true }).click();
  const panel = page.getByRole('region', { name: 'مدیریت خبرنامه', exact: true });
  await step('real readiness blocks sending without SMTP and history replaces pages', async () => {
    await panel.getByText(/ارسال ایمیل هنوز آماده نیست/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).isDisabled(), true);
    assert.equal(await panel.locator('article').count(), 20);
    await panel.getByRole('button', { name: 'بعدی', exact: true }).click();
    await panel.getByText('صفحه ۲', { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="مدیریت خبرنامه"] article').length === 3);
    assert.equal(await panel.getByRole('button', { name: 'بعدی', exact: true }).isDisabled(), true);
  });
  const keys = []; let first = true;
  // UI-only simulated acceptance; no real subscriber is emailed from this browser test.
  await page.route('**/operations/newsletter-campaigns/readiness/', route => route.fulfill({ json: { ready: true, issues: [], active_subscribers: 1 } }));
  await page.route('**/operations/newsletter-campaigns/', route => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().postDataJSON().request_key);
    if (first) { first = false; return route.fulfill({ status: 503, json: { detail: 'آزمون پاسخ ناموفق' } }); }
    return route.fulfill({ status: 202, json: { id: 999, status: 'queued' } });
  });
  await step('preview, cancel, reload and retry preserve the same request key', async () => {
    await page.getByRole('tab', { name: 'داشبورد', exact: true }).click();
    await page.getByRole('tab', { name: 'خبرنامه ایمیلی', exact: true }).click();
    await panel.getByText(/تنظیمات ارسال آماده است/).waitFor();
    await panel.getByLabel('موضوع ایمیل', { exact: true }).fill('خبرنامه آزمون مرورگر');
    await panel.getByLabel('متن خبرنامه', { exact: true }).fill('متن فارسی\n<script>untrusted</script>');
    await panel.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).click();
    await page.getByRole('dialog').getByText(/<script>untrusted/).waitFor();
    await page.getByRole('button', { name: 'بازگشت', exact: true }).click();
    assert.equal(keys.length, 0);
    await panel.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).click();
    await page.getByRole('button', { name: 'تأیید و ارسال خبرنامه', exact: true }).click();
    await page.getByRole('dialog').getByRole('alert').waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'خبرنامه ایمیلی', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('textarea')?.value.includes('<script>untrusted'));
    await panel.getByRole('button', { name: 'پیش‌نمایش و ارسال', exact: true }).click();
    await page.getByRole('button', { name: 'تأیید و ارسال خبرنامه', exact: true }).click();
    await panel.getByText('درخواست در صف ثبت شد؛ نتیجه را در سابقه ارسال‌ها ببینید.', { exact: true }).waitFor();
    assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
    assert.equal(await panel.getByLabel('متن خبرنامه', { exact: true }).inputValue(), '');
  });
  await step('admin panel fits 390px mobile', async () => {
    await page.setViewportSize({ width: 390, height: 1000 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    await page.screenshot({ path: 'artifacts/browser-audit/newsletter-admin-mobile.png', fullPage: true });
  });
  await step('unsubscribe requires explicit POST and works without login', async () => {
    const guest = await browser.newContext({ viewport: { width: 390, height: 850 } });
    const unsubscribe = await guest.newPage();
    let writes = 0;
    unsubscribe.on('request', r => { if (r.url().includes('/operations/newsletter/unsubscribe/') && r.method() === 'POST') writes++; });
    await unsubscribe.goto(base + '/newsletter/unsubscribe?token=' + token, { waitUntil: 'networkidle', timeout: 120000 });
    assert.equal(writes, 0);
    await unsubscribe.getByRole('button', { name: 'تأیید لغو عضویت', exact: true }).click();
    await unsubscribe.getByText('عضویت خبرنامه لغو شد.', { exact: true }).waitFor();
    assert.equal(writes, 1);
    assert(await unsubscribe.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    const output = execFileSync('docker', ['exec', 'karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', "from django.db import connection; assert connection.settings_dict['NAME']=='karvo_test_db'; from apps.operations.models import NewsletterSubscriber; print(NewsletterSubscriber.objects.get(email='newsletter-browser@example.com').is_active)"], { encoding: 'utf8' });
    assert.equal(output.trim().split('\n').at(-1), 'False');
    await unsubscribe.goto(base + '/newsletter/unsubscribe?token=invalid', { waitUntil: 'networkidle' });
    await unsubscribe.getByRole('alert').getByText('لینک لغو عضویت معتبر نیست.').waitFor();
    assert.equal(writes, 1);
    await guest.close();
  });
  assert.deepEqual(errors, []);
} catch (e) { await page.screenshot({ path: 'artifacts/browser-audit/newsletter-failure.png', fullPage: true }); throw e; }
finally { await writeFile('artifacts/browser-audit/newsletter.json', JSON.stringify({ results, errors }, null, 2)); await browser.close(); }
