import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [], errors = [];
const base = 'http://localhost:3001';
const api = 'http://localhost:8001/api/v1';
const contexts = [];
let page;
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (page) await page.screenshot({ path: 'artifacts/browser-audit/panels-failure.png', fullPage: true }); throw error; }
  finally { await writeFile('artifacts/browser-audit/panel-results.json', JSON.stringify({ results, errors }, null, 2)); }
}
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  contexts.push(context);
  const tab = await context.newPage(); tab.on('pageerror', error => errors.push(error.message)); return tab;
}
async function login(tab, role, route) {
  await tab.goto(base + '/login', { waitUntil: 'networkidle' });
  await tab.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-' + role);
  await tab.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await tab.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  await tab.waitForURL('**' + route); await tab.waitForLoadState('networkidle');
}
const expert = await newPage();
const subject = 'پرونده آزمایشی پنل ' + Date.now();
const report = 'گزارش آزمایشی بررسی خودرو؛ این داده فقط متعلق به محیط تست است.';
const answer = 'نتیجه آزمایشی رسیدگی داخلی ثبت شد.';
try {
  page = expert;
  await step('expert recovers from API failure, sees only assigned records and loads the next page', async () => {
    await expert.route('**/service-requests/expert/?*', route => route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی دریافت مأموریت' } }));
    await login(expert, 'expert', '/dashboard/expert');
    await expert.getByRole('alert').filter({ hasText: 'خطای آزمایشی' }).waitFor();
    assert.equal(await expert.getByText('مأموریتی با این وضعیت وجود ندارد', { exact: true }).count(), 0);
    await expert.unroute('**/service-requests/expert/?*');
    await expert.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await expert.getByText('Panel browser fixture 21', { exact: true }).waitFor();
    assert.equal(await expert.getByText(/^Panel browser fixture \d+$/).count(), 20);
    assert.equal(await expert.getByText('مأموریت کارشناس دیگر', { exact: false }).count(), 0);
    const pagination = expert.getByRole('navigation', { name: 'صفحه‌بندی مأموریت‌ها' });
    await pagination.getByRole('button', { name: 'بعدی', exact: true }).click();
    await expert.getByText('Panel browser fixture 0', { exact: true }).waitFor();
    assert.equal(await expert.getByText(/^Panel browser fixture \d+$/).count(), 2);
    await pagination.getByRole('button', { name: 'قبلی', exact: true }).click();
    await expert.getByText('Panel browser fixture 21', { exact: true }).waitFor();
    assert.equal(await expert.getByText(/^Panel browser fixture \d+$/).count(), 20);
  });
  await step('real status filter and duplicate-click protection start one mission', async () => {
    await expert.getByLabel('وضعیت مأموریت').selectOption('assigned');
    await expert.getByText('Panel browser fixture 21', { exact: true }).waitFor();
    let patches = 0; const listener = request => { if (request.url().includes('/service-requests/expert/') && request.method() === 'PATCH') patches++; };
    expert.on('request', listener);
    const saved = expert.waitForResponse(response => response.url().includes('/service-requests/expert/') && response.request().method() === 'PATCH');
    await expert.locator('div.rounded-xl.border.p-4').filter({ hasText: 'Panel browser fixture 21' }).getByRole('button', { name: 'شروع', exact: true }).evaluate(button => { button.click(); button.click(); });
    assert.equal((await saved).status(), 200);
    await expert.getByText('شروع مأموریت ثبت شد.', { exact: true }).waitFor();
    expert.off('request', listener); assert.equal(patches, 1);
    assert.equal(await expert.getByText('Panel browser fixture 21', { exact: true }).count(), 0);
    await expert.getByLabel('وضعیت مأموریت').selectOption('in_progress');
    await expert.getByText('Panel browser fixture 21', { exact: true }).waitFor();
  });
  await step('report dialog preserves text after failure and persists a real completed report', async () => {
    await expert.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    const dialog = expert.getByRole('dialog');
    assert.equal(await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).isDisabled(), true);
    await expert.getByLabel('گزارش کارشناسی', { exact: true }).fill(report);
    await expert.route('**/service-requests/expert/*/', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ذخیره گزارش' } }) : route.continue());
    await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await expert.getByLabel('گزارش کارشناسی', { exact: true }).inputValue(), report);
    await expert.unroute('**/service-requests/expert/*/');
    const saved = expert.waitForResponse(response => response.url().includes('/service-requests/expert/') && response.request().method() === 'PATCH');
    await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    assert.equal((await saved).status(), 200);
    await expert.getByText('گزارش و تکمیل مأموریت ثبت شد.', { exact: true }).waitFor();
    await expert.getByRole('dialog').waitFor({ state: 'hidden' });
  });
  await step('completed report reloads on mobile without horizontal overflow', async () => {
    await expert.setViewportSize({ width: 390, height: 844 });
    await expert.reload({ waitUntil: 'networkidle' });
    await expert.getByLabel('وضعیت مأموریت').selectOption('completed');
    await expert.getByText('گزارش کارشناس: ' + report, { exact: true }).waitFor();
    assert.equal(await expert.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await expert.screenshot({ path: 'artifacts/browser-audit/expert-mobile.png', fullPage: true });
  });
  const buyer = await newPage(); page = buyer;
  await step('requester sees the completed report and creates a persisted case', async () => {
    await login(buyer, 'buyer', '/dashboard/buyer');
    await buyer.getByRole('tab', { name: 'درخواست‌های من', exact: true }).click();
    await buyer.getByText('گزارش کارشناس: ' + report, { exact: true }).waitFor();
    await buyer.getByRole('tab', { name: 'گزارش و شکایت', exact: true }).click();
    await buyer.getByLabel('موضوع', { exact: true }).fill(subject);
    await buyer.getByLabel('شرح درخواست', { exact: true }).fill('شرح پرونده آزمایشی برای بررسی پیگیری واقعی');
    const saved = buyer.waitForResponse(response => response.url().includes('/operations/cases/') && response.request().method() === 'POST');
    await buyer.getByRole('button', { name: 'ثبت گزارش', exact: true }).click(); assert.equal((await saved).status(), 201);
    await buyer.getByRole('heading', { name: new RegExp(subject) }).waitFor();
    await buyer.reload({ waitUntil: 'networkidle' }); await buyer.getByRole('tab', { name: 'گزارش و شکایت', exact: true }).click();
    await buyer.getByRole('heading', { name: new RegExp(subject) }).waitFor();
  });
  const org = await newPage(); page = org;
  await step('organization validates and saves review, then refreshes open-case statistics', async () => {
    await login(org, 'org', '/organization');
    await org.getByRole('tab', { name: 'پرونده‌ها', exact: true }).click();
    const token = await org.evaluate(() => localStorage.getItem('azadgozar-access-token'));
    // Read current totals through the authenticated browser session rather than guessing fixture counts.
    const summaryResponse = await org.request.get(api + '/operations/organization/summary/', { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(summaryResponse.status(), 200);
    const before = await summaryResponse.json();
    const article = org.getByRole('article').filter({ hasText: subject });
    await article.getByLabel('وضعیت پرونده', { exact: true }).selectOption('resolved');
    await article.getByRole('button', { name: 'ذخیره نتیجه', exact: true }).click();
    await org.getByRole('alert').filter({ hasText: 'نتیجه رسیدگی را وارد کنید' }).waitFor();
    await article.getByLabel('نتیجه رسیدگی', { exact: true }).fill(answer);
    const saved = org.waitForResponse(response => response.url().includes('/operations/organization/') && response.request().method() === 'PATCH');
    const refreshed = org.waitForResponse(response => response.url().includes('/operations/organization/summary/') && response.request().method() === 'GET');
    await article.getByRole('button', { name: 'ذخیره نتیجه', exact: true }).click(); assert.equal((await saved).status(), 200);
    const after = await (await refreshed).json(); assert.equal(after.open_cases, before.open_cases - 1);
    await org.getByText('نتیجه رسیدگی ذخیره شد.', { exact: true }).waitFor();
    await org.reload({ waitUntil: 'networkidle' });
    await org.getByRole('tab', { name: 'پرونده‌ها', exact: true }).click();
    const persisted = org.getByRole('article').filter({ hasText: subject });
    assert.equal(await persisted.getByLabel('نتیجه رسیدگی', { exact: true }).inputValue(), answer);
  });
  await step('organization directories load real data and fit mobile', async () => {
    await org.setViewportSize({ width: 390, height: 844 });
    for (const [name, path] of [['کسب‌وکارها', 'businesses'], ['آگهی‌ها', 'listings']]) {
      const response = org.waitForResponse(response => response.url().includes('/operations/organization/' + path + '/'));
      await org.getByRole('button', { name: 'باز کردن منوی پنل سازمانی' }).click();
      await org.getByRole('dialog').getByRole('button', { name, exact: true }).click();
      assert.equal((await response).status(), 200);
      await org.waitForLoadState('networkidle'); assert.equal(await org.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await org.screenshot({ path: 'artifacts/browser-audit/organization-mobile.png', fullPage: true });
  });
  page = buyer;
  await step('requester receives the saved review and cannot access either privileged panel', async () => {
    await buyer.reload({ waitUntil: 'networkidle' }); await buyer.getByRole('tab', { name: 'گزارش و شکایت', exact: true }).click();
    await buyer.getByText('نتیجه رسیدگی: ' + answer, { exact: true }).waitFor();
    for (const route of ['/dashboard/expert', '/organization']) {
      let privateRequests = 0;
      const listener = request => { if (/operations\/organization|service-requests\/expert/.test(request.url())) privateRequests++; };
      buyer.on('request', listener); await buyer.goto(base + route, { waitUntil: 'networkidle' });
      await buyer.getByText('این پنل برای نقش حساب شما در دسترس نیست.', { exact: true }).waitFor();
      buyer.off('request', listener); assert.equal(privateRequests, 0);
    }
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/panel-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
