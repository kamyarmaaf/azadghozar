import { pathToFileURL } from 'node:url';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/reports-browser.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [], errors = [], base = 'http://localhost:3004';
await mkdir('artifacts/browser-audit', { recursive: true });
async function pageFor(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.route('http://localhost:8000/api/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' } });
    await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  await context.addInitScript(({ user, role }) => {
    localStorage.setItem('azadgozar-access-token', user.access); localStorage.setItem('azadgozar-refresh-token', user.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: user.id, name: 'آزمون گزارش '+role, role, dashboardPage: role === 'org' ? 'org-panel' : 'admin-dashboard', avatar: 'آ' } }, version: 0 }));
  }, { user: fixture[role], role });
  const page = await context.newPage(); page.setDefaultTimeout(60_000); page.on('pageerror', error => errors.push(error.message));
  return { context, page };
}
const org = await pageFor('org'), admin = await pageFor('admin');
try {
  await org.page.goto(base+'/organization/reports', { waitUntil: 'domcontentloaded' });
  const panel = org.page.getByRole('region', { name: 'گزارش‌های جامع سازمانی', exact: true });
  await panel.locator('article').first().waitFor(); assert.equal(await panel.locator('article').count(), 25);
  await panel.getByRole('button', { name: 'بعدی', exact: true }).click();
  await panel.getByText('صفحه ۲', { exact: true }).waitFor();
  await panel.locator('article').first().waitFor(); assert.ok(await panel.locator('article').count() <= 25);
  await panel.getByLabel('نوع گزارش سازمانی').selectOption('permits');
  await panel.getByText('مجموعه گزارش آزمایشی', { exact: true }).waitFor();
  const downloadPromise = org.page.waitForEvent('download');
  await panel.getByRole('button', { name: 'دریافت خروجی CSV', exact: true }).click();
  const file = await downloadPromise; const csv = await readFile(await file.path(), 'utf8');
  assert.ok(csv.includes('مجموعه گزارش آزمایشی')); assert.ok(!csv.includes('PRIVATE-REPORT-NOTE'));
  await org.page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await org.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
  await org.page.screenshot({ path: 'artifacts/browser-audit/organization-report-mobile.png' });
  results.push({ organization: true, pagination: true, export: true, privateFieldsExcluded: true, mobile: true });
  const response = await admin.context.request.post('http://localhost:8001/api/v1/operations/faqs/', { headers: { Authorization: `Bearer ${fixture.admin.access}` }, data: { question: fixture.prefix+'audit-question', answer: 'PRIVATE-REPORT-ANSWER' } });
  assert.equal(response.status(), 201);
  await admin.page.goto(base+'/dashboard/admin/reports', { waitUntil: 'domcontentloaded' });
  const daily = admin.page.getByRole('region', { name: 'گزارش عملکرد روزانه', exact: true });
  await daily.getByRole('button', { name: 'نمایش جدول روزانه' }).waitFor();
  await daily.getByRole('button', { name: 'نمایش جدول روزانه' }).click();
  assert.ok(await daily.locator('tbody tr').count() >= 7);
  const audit = admin.page.getByRole('region', { name: 'تاریخچه عملیات مدیران', exact: true });
  await audit.getByLabel('شناسه مدیر', { exact: true }).fill(String(fixture.admin.id));
  await audit.getByRole('button').filter({ hasText: 'ثبت مقاله' }).count();
  const event = audit.getByRole('button').filter({ hasText: 'ثبت سؤال متداول' });
  await event.first().click();
  await admin.page.getByRole('dialog', { name: 'جزئیات عملیات مدیر' }).waitFor();
  assert.ok(!(await admin.page.getByRole('dialog').innerText()).includes('PRIVATE-REPORT-ANSWER'));
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await admin.page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await admin.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
  await admin.page.screenshot({ path: 'artifacts/browser-audit/admin-report-mobile.png' });
  results.push({ admin: true, dailyTable: true, realMutationAudited: true, auditDialog: true, privatePayloadExcluded: true, mobile: true });
  assert.deepEqual(errors, []);
} catch (error) {
  console.error((await org.page.locator('body').innerText()).slice(-2000));
  console.error((await admin.page.locator('body').innerText()).slice(-2000));
  throw error;
} finally {
  await writeFile('artifacts/browser-audit/reports-results.json', JSON.stringify({ results, errors }, null, 2));
  await org.context.close(); await admin.context.close(); await browser.close();
}
