// Guest workflow smoke test. Every API call, OTP and report is synthetic.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const requestId = '12535260-e3cf-477e-8a6a-793739b7900d';
const attachmentId = 'a2588130-13ae-4adb-b2c7-0209a628378a';
const capability = 'synthetic-guest-report-capability';
const privateNote = 'نتیجهٔ خصوصی کارشناسی مهمان؛ این متن فقط پس از تأیید نمایش داده می‌شود.';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const date = '2026-11-27T09:00:00Z';
const file = { id: attachmentId, original_name: 'نتیجه.pdf', content_type: 'application/pdf', size: 40, created_at: date };
const report = { id: requestId, service_type_label: 'بازرسی خودرو', vehicle_type: 'خودروی آزمایشی', assigned_expert_name: 'کارشناس آزمون', expert_note: privateNote, admin_note: 'توضیح نهایی پشتیبانی', completed_at: date, created_at: date, report_attachments: [file] };
let ttl = 600, expired = false, linked = false, otpSends = 0, holdDownload = false, releaseDownload, downloadStarted;
const requests = [], results = [], errors = [];
await context.route('**/api/v1/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, method: req.method(), capabilityHeader: req.headers().authorization?.startsWith('ServiceReport ') || false });
  let data = { results: [], count: 0, unread_count: 0, next: null, previous: null };
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/service-requests/track/')) data = { id: requestId, service_type_label: 'بازرسی خودرو', status: 'completed', status_label: 'تکمیل‌شده', scheduled_for: null, admin_note: '', created_at: date, updated_at: date, report_available: true, guest_report_allowed: !linked };
  if (path.endsWith('/guest-report/request-otp/')) { otpSends++; data = { expires_in: 120, resend_in: 1 }; }
  if (path.endsWith('/guest-report/verify/')) {
    if (req.postDataJSON().otp !== '123456') return route.fulfill({ status: 400, json: { detail: 'کد تأیید اشتباه است.' }, headers: cors });
    data = { report_token: capability, expires_in: ttl, report };
  }
  if (path.includes(`/guest-report/${requestId}/`)) {
    assert.equal(req.headers().authorization, `ServiceReport ${capability}`);
    assert.equal(req.url().includes(capability), false);
    if (holdDownload) {
      downloadStarted(); await new Promise(resolve => { releaseDownload = resolve; });
    }
    if (expired) return route.fulfill({ status: 401, json: { detail: 'دسترسی گزارش پایان یافته است؛ دوباره تأیید کنید.' }, headers: cors }).catch(() => {});
    return route.fulfill({ status: 200, body: path.includes('/attachments/') ? '%PDF-1.4\nsynthetic private attachment' : `\ufeff${privateNote}`, headers: { ...cors, 'content-type': path.includes('/attachments/') ? 'application/pdf' : 'text/plain; charset=utf-8', 'cache-control': 'private, no-store' } }).catch(() => {});
  }
  return route.fulfill({ status: 200, json: data, headers: cors });
});
const page = await context.newPage();
page.setDefaultTimeout(45000);
page.on('pageerror', error => errors.push(error.message));
const downloads = []; page.on('download', item => downloads.push(item));
const panel = page.getByRole('region', { name: 'گزارش نهایی درخواست', exact: true });
await mkdir('artifacts/browser-audit', { recursive: true });
async function track() {
  await page.locator('#service-tracking-code').fill(requestId);
  await page.locator('#service-tracking-phone').fill('09121112233');
  await page.getByRole('button', { name: 'مشاهده وضعیت', exact: true }).click();
}
async function verify() {
  await panel.getByRole('button', { name: 'دریافت کد تأیید گزارش', exact: true }).click();
  await panel.getByLabel('کد تأیید پیامکی گزارش', { exact: true }).fill('123456');
  await panel.getByRole('button', { name: 'تأیید و مشاهده گزارش', exact: true }).click();
  await panel.getByText(privateNote, { exact: true }).waitFor();
}
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
try {
  await page.goto(`${base}/services/inspection`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await track();
  await step('tracking shows completion without disclosing report text, filenames or downloads', async () => {
    await panel.waitFor(); assert.equal(await page.getByText(privateNote, { exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'دریافت نتیجه.pdf', exact: true }).count(), 0);
    assert.equal(otpSends, 0);
  });
  await step('wrong OTP is recoverable; valid OTP shows the report without storing its capability', async () => {
    await panel.getByRole('button', { name: 'دریافت کد تأیید گزارش', exact: true }).click();
    await panel.getByLabel('کد تأیید پیامکی گزارش', { exact: true }).fill('000000');
    await panel.getByRole('button', { name: 'تأیید و مشاهده گزارش', exact: true }).click();
    await panel.getByRole('alert').filter({ hasText: 'کد تأیید اشتباه است' }).waitFor();
    await panel.getByLabel('کد تأیید پیامکی گزارش', { exact: true }).fill('123456');
    await panel.getByRole('button', { name: 'تأیید و مشاهده گزارش', exact: true }).click();
    await panel.getByText(privateNote, { exact: true }).waitFor();
    assert.equal((await page.content()).includes(capability), false);
    assert.equal(await page.evaluate(value => Object.values(localStorage).some(item => item.includes(value)) || Object.values(sessionStorage).some(item => item.includes(value)), capability), false);
    assert.equal(page.url().includes(capability), false);
  });
  await step('final text and attachment download through the scoped private header', async () => {
    for (const [label, filename] of [['دانلود گزارش نهایی (متن)', `service-report-${requestId}.txt`], ['دریافت نتیجه.pdf', 'نتیجه.pdf']]) {
      const pending = page.waitForEvent('download');
      await panel.getByRole('button', { name: label, exact: true }).click();
      assert.equal((await pending).suggestedFilename(), filename);
    }
    await panel.getByRole('button', { name: 'بستن گزارش', exact: true }).click();
    assert.equal(await panel.getByText(privateNote, { exact: true }).count(), 0);
  });
  await step('the access deadline clears the report without automatically sending another OTP', async () => {
    ttl = 1; await verify(); const sent = otpSends;
    await panel.getByRole('alert').filter({ hasText: 'دسترسی موقت گزارش پایان یافت' }).waitFor();
    assert.equal(await panel.getByText(privateNote, { exact: true }).count(), 0); assert.equal(otpSends, sent);
  });
  await step('changing tracking identity cancels a private download before a file is saved', async () => {
    ttl = 600; await verify();
    const started = new Promise(resolve => { downloadStarted = resolve; });
    holdDownload = true; const before = downloads.length;
    await panel.getByRole('button', { name: 'دانلود گزارش نهایی (متن)', exact: true }).click(); await started;
    await page.locator('#service-tracking-code').fill('different-request');
    await panel.waitFor({ state: 'hidden' }); releaseDownload(); holdDownload = false;
    await page.waitForTimeout(250); assert.equal(downloads.length, before);
  });
  await step('mobile expiry returns to verification and linked account reports remain account-only', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await track(); await verify();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    expired = true;
    await panel.getByRole('button', { name: 'دریافت نتیجه.pdf', exact: true }).click();
    await panel.getByRole('alert').filter({ hasText: 'دسترسی گزارش پایان یافته' }).waitFor();
    assert.equal(await panel.getByText(privateNote, { exact: true }).count(), 0);
    await page.screenshot({ path: 'artifacts/browser-audit/guest-report-mobile.png', fullPage: true });
    linked = true; const sent = otpSends; await track();
    await page.getByText('گزارش و پیوست‌های این درخواست در پنل حساب ثبت‌کننده قابل دریافت است.', { exact: true }).waitFor();
    assert.equal(await panel.count(), 0); assert.equal(otpSends, sent);
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/guest-report-failure.png', fullPage: true }).catch(() => {});
  console.error(`Page errors: ${JSON.stringify(errors)}`); throw error;
} finally {
  releaseDownload?.();
  await writeFile('artifacts/browser-audit/guest-report-results.json', JSON.stringify({ api: 'synthetic', otp: 'synthetic, no SMS sent', results, requests, errors }, null, 2));
  await browser.close();
}
