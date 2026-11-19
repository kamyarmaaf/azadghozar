import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1', out = 'artifacts/services-journey';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const stamp = Date.now(), name = 'ServiceJourney ' + stamp, description = 'Services browser fixture ' + stamp;
const note = 'مدارک خودرو را برای هماهنگی همراه داشته باشید.\nتوضیح پشتیبانی ' + stamp;
const report = 'بدنه و مشخصات خودرو بررسی شد.\nنتیجه کارشناسی ' + stamp;
const results = [], errors = [];
let buyer, admin, expert, current, record;
async function save() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, requestId: record?.id }, null, 2)); }
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (current) { await current.page.screenshot({ path: out + '/failure.png', fullPage: true }); console.log((await current.page.locator('main').first().innerText()).slice(-3000)); } throw error; }
  finally { await save(); }
}
async function login(username, role, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', e => errors.push({ role, message: e.message }));
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill(username);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 200); const data = await response.json();
  await page.waitForURL('**/dashboard/' + role);
  return { context, page, user: data.user, headers: { Authorization: 'Bearer ' + data.access } };
}
const patchResponse = page => page.waitForResponse(r => r.url().endsWith('/service-requests/admin/' + record.id + '/') && r.request().method() === 'PATCH');
const adminRow = () => admin.page.getByRole('row').filter({ hasText: name });
async function openAdmin() {
  current = admin; await admin.page.goto(base + '/dashboard/admin/services', { waitUntil: 'domcontentloaded' });
  await admin.page.getByPlaceholder('نام، موبایل یا کد پیگیری').fill(record.id);
  await adminRow().waitFor();
}
try {
  buyer = await login('browser-audit-buyer', 'buyer', 390);
  admin = await login('browser-audit-admin', 'admin', 1440);
  expert = await login('browser-service-expert', 'expert', 390);
  await step('buyer submits a service with retry, one record and a real tracking code', async () => {
    current = buyer; const page = buyer.page;
    await page.goto(base + '/services/inspection', { waitUntil: 'domcontentloaded' });
    await page.getByLabel('نام و نام خانوادگی', { exact: true }).fill(name);
    await page.getByLabel('شماره تماس', { exact: true }).fill('09120000092');
    await page.getByLabel('نوع خودرو', { exact: true }).selectOption({ label: 'سواری' });
    await page.getByLabel('جزئیات درخواست', { exact: true }).fill(description);
    await page.route('**/api/v1/service-requests/', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ثبت خدمت' } }) : r.continue());
    await page.getByRole('button', { name: 'ثبت درخواست', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی ثبت خدمت' }).waitFor();
    assert.equal(await page.getByLabel('جزئیات درخواست', { exact: true }).inputValue(), description);
    await page.unroute('**/api/v1/service-requests/');
    let posts = 0; const listener = r => { if (r.url().endsWith('/api/v1/service-requests/') && r.method() === 'POST') posts++; }; page.on('request', listener);
    const pending = page.waitForResponse(r => r.url().endsWith('/api/v1/service-requests/') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'ثبت درخواست', exact: true }).evaluate(el => { el.click(); el.click(); });
    const response = await pending; assert.equal(response.status(), 201); record = await response.json();
    await page.getByText('درخواست شما ثبت شد', { exact: true }).waitFor();
    await page.getByText(record.id, { exact: true }).waitFor(); assert.equal(posts, 1); page.off('request', listener);
    assert.match(record.id, /^[0-9a-f-]{36}$/); assert.equal(record.status, 'new');
  });
  await step('admin assigns an active expert and saves a visible support note', async () => {
    await openAdmin(); const page = admin.page;
    const experts = await page.request.get(api + '/service-requests/admin/experts/', { headers: admin.headers });
    const expertOption = (await experts.json()).results.find(item => item.name === 'کارشناس آزمون خدمات'); assert.ok(expertOption);
    let pending = patchResponse(page);
    await adminRow().getByRole('combobox', { name: 'انتخاب کارشناس برای ' + name, exact: true }).selectOption(String(expertOption.id));
    let response = await pending; assert.equal(response.status(), 200); assert.equal((await response.json()).status, 'assigned');
    await adminRow().getByRole('button', { name: 'مشاهده و توضیحات', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.getByLabel('توضیح پشتیبانی برای متقاضی', { exact: true }).fill(note);
    pending = patchResponse(page); await dialog.getByRole('button', { name: 'ذخیره توضیح', exact: true }).click();
    response = await pending; assert.equal(response.status(), 200); assert.equal((await response.json()).admin_note, note);
    await page.keyboard.press('Escape');
  });
  await step('admin books a Jalali date and Tehran time for the assigned expert', async () => {
    const page = admin.page;
    await adminRow().getByRole('button', { name: 'انتخاب تاریخ و ساعت شمسی نوبت', exact: true }).click();
    const calendar = page.getByLabel('تقویم شمسی نوبت کارشناس', { exact: true });
    await calendar.locator('button.rdp-button_next').click();
    await calendar.locator('button[data-day]:not([disabled])').first().click();
    await calendar.getByRole('combobox', { name: /^ساعت/ }).selectOption('11');
    await calendar.getByRole('combobox', { name: /^دقیقه/ }).selectOption('15');
    await calendar.getByRole('button', { name: 'تأیید تاریخ و ساعت', exact: true }).click();
    const pending = patchResponse(page); await adminRow().getByRole('button', { name: 'ثبت نوبت', exact: true }).click();
    const response = await pending; assert.equal(response.status(), 200); record = await response.json();
    assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(record.scheduled_for)), '11:15');
  });
  await step('only the assigned expert starts and completes the mission with a persistent report', async () => {
    current = expert; const page = expert.page; await page.goto(base + '/dashboard/expert', { waitUntil: 'domcontentloaded' });
    const mission = page.locator('div.rounded-xl.border.p-4').filter({ hasText: name });
    const url = api + '/service-requests/expert/' + record.id + '/';
    const denied = await buyer.page.request.patch(url, { headers: buyer.headers, data: { status: 'in_progress' } }); assert.ok([403, 404].includes(denied.status()));
    let pending = page.waitForResponse(r => r.url() === url && r.request().method() === 'PATCH');
    await mission.getByRole('button', { name: 'شروع', exact: true }).click();
    assert.equal((await pending).status(), 200);
    await mission.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'ثبت گزارش کارشناسی' });
    assert.equal(await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).isDisabled(), true);
    await dialog.getByLabel('گزارش کارشناسی', { exact: true }).fill(report);
    await page.route('**/service-requests/expert/' + record.id + '/', r => r.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ثبت گزارش' } }));
    await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    await dialog.getByRole('alert').waitFor(); assert.equal(await dialog.getByLabel('گزارش کارشناسی', { exact: true }).inputValue(), report);
    await page.unroute('**/service-requests/expert/' + record.id + '/');
    pending = page.waitForResponse(r => r.url() === url && r.request().method() === 'PATCH');
    await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    const response = await pending; assert.equal(response.status(), 200); record = await response.json();
    assert.equal(record.status, 'completed'); assert.equal(record.expert_note, report); assert.ok(record.completed_at);
    await page.reload({ waitUntil: 'domcontentloaded' }); await mission.getByText('گزارش کارشناس: ' + report, { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  });
  await step('buyer sees the support note and report; completion notification opens real details and becomes read', async () => {
    current = buyer; const page = buyer.page; await page.goto(base + '/dashboard/buyer/requests', { waitUntil: 'domcontentloaded' });
    const card = page.locator('[data-slot="card"]').filter({ hasText: record.id }).last();
    await card.getByText('تکمیل‌شده', { exact: true }).waitFor(); await card.getByText('توضیح پشتیبانی: ' + note, { exact: true }).waitFor();
    await card.getByText('گزارش کارشناس: ' + report, { exact: true }).waitFor();
    await page.goto(base + '/dashboard/buyer/notifications', { waitUntil: 'domcontentloaded' });
    const notice = page.locator('article').filter({ hasText: 'بازرسی خودرو: تکمیل‌شده' }).first();
    const detailsResponse = page.waitForResponse(r => /\/notifications\/\d+\/$/.test(r.url()) && r.request().method() === 'GET');
    const readResponse = page.waitForResponse(r => /\/notifications\/\d+\/$/.test(r.url()) && r.request().method() === 'PATCH');
    await notice.getByRole('button', { name: /مشاهده جزئیات/ }).click();
    const response = await detailsResponse; assert.equal(response.status(), 200); const data = await response.json();
    assert.equal(data.service_request.id, record.id);
    const dialog = page.getByRole('dialog', { name: 'جزئیات اعلان' });
    await dialog.getByText(report, { exact: true }).last().waitFor(); await dialog.getByText(note, { exact: true }).waitFor();
    assert.equal((await readResponse).status(), 200);
    const readNotice = await page.request.get(api + '/operations/notifications/' + data.id + '/', { headers: buyer.headers }); assert.equal((await readNotice.json()).is_read, true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await dialog.getByRole('button', { name: 'بستن', exact: true }).click();
  });
  await step('public tracking requires the matching mobile and admin retains the final report', async () => {
    const wrong = await buyer.page.request.post(api + '/service-requests/track/', { data: { tracking_code: record.id, contact_phone: '09120000095' } }); assert.equal(wrong.status(), 404);
    const tracked = await buyer.page.request.post(api + '/service-requests/track/', { data: { tracking_code: record.id.slice(0, 8).toUpperCase(), contact_phone: '۰۹۱۲۰۰۰۰۰۹۲' } });
    assert.equal(tracked.status(), 200); const data = await tracked.json(); assert.equal(data.status, 'completed'); assert.equal(data.admin_note, note);
    assert.ok(!('expert_note' in data));
    await openAdmin(); await adminRow().getByRole('button', { name: 'مشاهده و توضیحات', exact: true }).click();
    await admin.page.getByRole('dialog').getByText('گزارش کارشناس: ' + report, { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  });
} finally { await save(); await browser.close(); }
