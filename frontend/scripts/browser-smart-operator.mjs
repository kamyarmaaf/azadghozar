import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/smart-operator-browser.json', 'utf8'));
assert.ok(fixture.prefix.startsWith('operator-browser-'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const base = 'http://localhost:3002', results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
async function session(auth) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.route('http://localhost:8000/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' } });
    await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  await context.addInitScript(auth => {
    localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'آزمون شناسنامه', role: auth.role, dashboardPage: auth.role === 'buyer' ? 'buyer-dashboard' : 'smart-id-dashboard', avatar: 'آ' } }, version: 0 }));
  }, auth);
  const page = await context.newPage(); page.setDefaultTimeout(60_000); page.on('pageerror', e => errors.push(e.message));
  return { context, page };
}
const owner = await session(fixture.owner), op = await session(fixture.operator);
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS '+name); }
  catch (e) { results.push({ name, passed: false, error: e.message }); await owner.page.screenshot({ path: 'artifacts/browser-audit/operator-owner-failure.png', fullPage: true }); await op.page.screenshot({ path: 'artifacts/browser-audit/operator-failure.png', fullPage: true }); console.error((await op.page.locator('body').innerText()).slice(-3500)); throw e; }
  finally { await writeFile('artifacts/browser-audit/smart-operator-results.json', JSON.stringify({ results, errors }, null, 2)); }
}
const panel = () => op.page.getByRole('region', { name: 'پرونده‌های دارای مجوز', exact: true });
const readRecords = () => op.page.waitForResponse(r => r.url().includes('/smart-vehicles/operator/records/?') && r.request().method() === 'GET');
try {
  await step('public queue is filtered, bounded and uses next/previous pages', async () => {
    await op.page.goto(base+'/dashboard/smart-id', { waitUntil: 'domcontentloaded' });
    await op.page.getByLabel('جست‌وجوی صف خودروها', { exact: true }).fill('صف آزمون');
    await op.page.getByRole('button', { name: 'بررسی اطلاعات', exact: true }).first().waitFor();
    assert.equal(await op.page.getByRole('button', { name: 'بررسی اطلاعات', exact: true }).count(), 25);
    assert.ok(!(await op.page.locator('table').innerText()).includes('خودرو 27'));
    await op.page.getByRole('button', { name: 'بعدی', exact: true }).click();
    await op.page.getByRole('button', { name: 'بررسی اطلاعات', exact: true }).first().waitFor();
    assert.equal(await op.page.getByRole('button', { name: 'بررسی اطلاعات', exact: true }).count(), 2);
    await op.page.getByRole('button', { name: 'قبلی', exact: true }).click();
    await op.page.getByRole('button', { name: 'بررسی اطلاعات', exact: true }).first().waitFor();
    assert.equal(await op.page.getByRole('button', { name: 'بررسی اطلاعات', exact: true }).count(), 25);
  });
  await step('operator pagination and server search never expose an unshared private file', async () => {
    await op.page.goto(base+'/dashboard/smart-id/records', { waitUntil: 'domcontentloaded' });
    await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).first().waitFor();
    assert.equal(await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).count(), 12);
    let waiting = readRecords(); await panel().getByRole('button', { name: 'بعدی', exact: true }).click(); await waiting;
    await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).first().waitFor();
    assert.equal(await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).count(), 12);
    waiting = readRecords(); await panel().getByLabel('جست‌وجوی پرونده‌ها', { exact: true }).fill('پرونده 00'); await waiting;
    await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).first().waitFor();
    assert.equal(await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).count(), 1);
    waiting = readRecords(); await panel().getByLabel('جست‌وجوی پرونده‌ها', { exact: true }).fill('کمری ویژه'); await waiting;
    await panel().getByText('پرونده‌ای با این شرایط و مجوز فعال وجود ندارد.', { exact: true }).waitFor();
  });
  await step('owner explicitly verifies operator and grants separate private scopes', async () => {
    await owner.page.goto(base+'/smart-id', { waitUntil: 'domcontentloaded' });
    await owner.page.getByRole('button').filter({ has: owner.page.getByRole('heading', { name: 'تویوتا کمری ویژه', exact: true }) }).click();
    const modal = owner.page.getByRole('dialog').last();
    await modal.getByRole('tab', { name: 'دسترسی اپراتور', exact: true }).click();
    const access = owner.page.getByRole('region', { name: 'دسترسی اپراتور', exact: true });
    assert.equal(await access.getByRole('checkbox').nth(0).isChecked(), false);
    assert.equal(await access.getByRole('checkbox').nth(1).isChecked(), false);
    await access.getByLabel('شناسه اپراتور', { exact: true }).fill(String(fixture.operator.id));
    await access.getByRole('button', { name: 'بررسی هویت اپراتور', exact: true }).click();
    await access.getByText(/اپراتور انتخاب‌شده:/).waitFor();
    await access.getByRole('checkbox', { name: /اجازه مشاهده سوابق خدمات/ }).check();
    await access.getByRole('checkbox', { name: /اجازه مشاهده و دریافت همه مدارک/ }).check();
    await access.getByRole('checkbox', { name: /هویت اپراتور و محدوده/ }).check();
    await access.getByRole('button', { name: 'اعطای دسترسی', exact: true }).click();
    await access.getByRole('button', { name: 'لغو دسترسی', exact: true }).waitFor();
    assert.equal(await access.getByRole('checkbox', { name: /اجازه مشاهده سوابق خدمات/ }).isChecked(), false);
    assert.equal(await access.getByRole('checkbox', { name: /اجازه مشاهده و دریافت همه مدارک/ }).isChecked(), false);
  });
  await step('operator reads authorized services/documents and saves a real owner-visible report', async () => {
    await panel().getByRole('button', { name: 'به‌روزرسانی', exact: true }).click();
    await panel().getByRole('button', { name: 'باز کردن پرونده', exact: true }).click();
    const modal = op.page.getByRole('dialog');
    await modal.getByText('توضیحات خصوصی مالک', { exact: true }).waitFor();
    await modal.getByRole('button', { name: 'سوابق خدمات', exact: true }).click();
    await modal.getByRole('heading', { name: 'تعویض روغن خصوصی', exact: true }).waitFor();
    await modal.getByRole('button', { name: 'مدارک خودرو', exact: true }).click();
    await modal.getByRole('heading', { name: 'کارت خصوصی', exact: true }).waitFor();
    const download = op.page.waitForEvent('download'); await modal.getByRole('button', { name: 'دریافت مدرک', exact: true }).click();
    assert.equal((await download).suggestedFilename(), 'car.png');
    await modal.getByRole('button', { name: 'گزارش بررسی', exact: true }).click();
    await modal.getByLabel('گزارش بررسی', { exact: true }).fill('مدرک بررسی شد؛ برای تکمیل پرونده تصویر پشت کارت را اضافه کنید.');
    await modal.getByRole('button', { name: 'ثبت گزارش برای مالک', exact: true }).click();
    await modal.getByText('گزارش ثبت شد و برای مالک قابل مشاهده است.', { exact: true }).waitFor();
    await modal.getByText('مدرک بررسی شد؛ برای تکمیل پرونده تصویر پشت کارت را اضافه کنید.', { exact: true }).waitFor();
    await op.page.keyboard.press('Escape');
    const access = owner.page.getByRole('region', { name: 'دسترسی اپراتور', exact: true });
    await access.getByRole('button', { name: 'گزارش‌های اپراتور', exact: true }).click();
    await owner.page.getByRole('dialog').last().getByText('مدرک بررسی شد؛ برای تکمیل پرونده تصویر پشت کارت را اضافه کنید.', { exact: true }).waitFor();
    await owner.page.keyboard.press('Escape');
  });
  await step('owner revocation removes future operator access and preserves reports', async () => {
    const access = owner.page.getByRole('region', { name: 'دسترسی اپراتور', exact: true });
    await access.getByRole('button', { name: 'لغو دسترسی', exact: true }).click();
    await owner.page.getByRole('dialog').last().getByRole('button', { name: 'تأیید لغو دسترسی', exact: true }).click();
    await access.getByText(/^لغوشده · پایان:/).waitFor();
    await panel().getByRole('button', { name: 'به‌روزرسانی', exact: true }).click();
    await panel().getByText('پرونده‌ای با این شرایط و مجوز فعال وجود ندارد.', { exact: true }).waitFor();
    await access.getByRole('button', { name: 'گزارش‌های اپراتور', exact: true }).click();
    await owner.page.getByRole('dialog').last().getByText('مدرک بررسی شد؛ برای تکمیل پرونده تصویر پشت کارت را اضافه کنید.', { exact: true }).waitFor();
    await owner.page.keyboard.press('Escape');
  });
  await step('mobile layouts and aborting reads when leaving operator panel', async () => {
    for (const { page } of [op, owner]) {
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await owner.page.screenshot({ path: 'artifacts/browser-audit/operator-access-mobile.png' });
    await op.page.screenshot({ path: 'artifacts/browser-audit/operator-records-mobile.png' });
    let started, release; const start = new Promise(resolve => { started = resolve; }); const gate = new Promise(resolve => { release = resolve; });
    await op.context.route('http://localhost:8000/api/v1/smart-vehicles/operator/records/**', async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      started(); await gate;
      await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') }).catch(() => {});
    });
    const failed = op.page.waitForEvent('requestfailed', r => r.url().includes('/smart-vehicles/operator/records/')); failed.catch(() => {});
    await panel().getByRole('button', { name: 'به‌روزرسانی', exact: true }).click(); await start;
    try { await op.page.getByRole('button', { name: 'صفحه اصلی آزادگذر', exact: true }).first().click(); await panel().waitFor({ state: 'detached' }); await failed; }
    finally { release(); }
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/smart-operator-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
