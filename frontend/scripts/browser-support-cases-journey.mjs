import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1', out = 'artifacts/support-cases-journey';
await mkdir(out, { recursive: true });
const run = String(Date.now()), results = [], errors = [];
const subject = 'بررسی آگهی و پیگیری درخواست ' + run;
const description = 'شرح درخواست و بررسی پاسخ فروشنده\n' + 'متن پیگیری '.repeat(18) + '\n' + 'A'.repeat(150);
const responseText = 'موضوع بررسی شد و نتیجه برای شما ثبت شد.\nپاسخ پرونده ' + run;
const replyText = 'پیام شما بررسی شد؛ برای هماهنگی آماده‌ایم. ' + run;
const closingNote = 'هماهنگی انجام شد و گفتگو پایان یافت. ' + run;
let fixture, browser, buyer, admin, outsider, current, caseId, conversationId;
function control(action) {
  const output = execFileSync('docker', ['exec', '-e', 'SUPPORT_JOURNEY_RUN=' + run, '-e', 'SUPPORT_JOURNEY_ACTION=' + action,
    'karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', "exec(open('tests/browser_support_cases_fixture.py',encoding='utf-8').read())"], { encoding: 'utf8', timeout: 45000 });
  return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}
async function save() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, run, caseId, conversationId }, null, 2)); }
async function step(name, fn) {
  try { await fn(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (current) { await current.page.screenshot({ path: out + '/failure.png', fullPage: true }); console.log((await current.page.locator('main').first().innerText()).slice(-2500)); } throw error; }
  finally { await save(); }
}
async function login(role, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', error => errors.push({ role, message: error.message }));
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' }); assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill(fixture.users[role].username);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  const result = await pending; assert.equal(result.status(), 200); const data = await result.json();
  await page.waitForURL('**/dashboard/' + (role === 'admin' ? 'admin' : 'buyer'));
  return { context, page, headers: { Authorization: 'Bearer ' + data.access } };
}
const caseCard = page => page.locator(`[data-case-id="${caseId}"]`);
async function caseDecision(status, response) {
  const page = admin.page, card = caseCard(page);
  if (await card.locator('details').getAttribute('open') === null) await card.locator('summary').click();
  await card.getByLabel('وضعیت پرونده', { exact: true }).selectOption(status);
  await card.getByLabel('نتیجه رسیدگی', { exact: true }).fill(response);
  const pending = page.waitForResponse(r => r.url().endsWith(`/organization/${caseId}/`) && r.request().method() === 'PATCH');
  await card.getByRole('button', { name: 'ذخیره نتیجه', exact: true }).click();
  assert.equal((await pending).status(), 200);
}
async function screenshotWidths(user, widths, name) {
  for (const width of widths) {
    await user.page.setViewportSize({ width, height: 900 });
    assert.equal(await user.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow at ' + width);
    if (width === 390 || width === 1440) await user.page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
  }
}
try {
  fixture = control('seed'); browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
  buyer = await login('buyer', 390); admin = await login('admin', 1440); outsider = await login('outsider', 390);
  await step('buyer creates a private complaint; errors preserve the form and double submit creates one case', async () => {
    current = buyer; const page = buyer.page; await page.goto(base + '/dashboard/buyer/complaints', { waitUntil: 'domcontentloaded' });
    await page.getByLabel('موضوع', { exact: true }).fill(subject); await page.getByLabel('شرح درخواست', { exact: true }).fill(description);
    await page.route('**/operations/cases/', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ثبت پرونده' } }) : r.continue());
    await page.getByRole('button', { name: 'ثبت گزارش', exact: true }).click(); await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی ثبت پرونده' }).waitFor();
    assert.equal(await page.getByLabel('شرح درخواست', { exact: true }).inputValue(), description); await page.unroute('**/operations/cases/');
    let posts = 0; const listener = r => { if (r.url().endsWith('/operations/cases/') && r.method() === 'POST') posts++; }; page.on('request', listener);
    const pending = page.waitForResponse(r => r.url().endsWith('/operations/cases/') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'ثبت گزارش', exact: true }).evaluate(el => { el.click(); el.click(); });
    const result = await pending; assert.equal(result.status(), 201); caseId = (await result.json()).id;
    await caseCard(page).getByText(subject, { exact: true }).waitFor(); assert.equal(posts, 1); page.off('request', listener);
    const privateCases = await outsider.page.request.get(api + '/operations/cases/', { headers: outsider.headers }); assert.equal((await privateCases.json()).count, 0);
    const forbidden = await outsider.page.request.patch(`${api}/operations/organization/${caseId}/`, { headers: outsider.headers, data: { status: 'resolved', response: 'forbidden' } }); assert.equal(forbidden.status(), 403);
    await screenshotWidths(buyer, [320, 390, 768, 1440], 'buyer-complaints');
  });
  await step('admin reviews and closes the complaint; the buyer receives the full response and notification', async () => {
    current = admin; const page = admin.page; await page.goto(base + '/dashboard/admin/complaints', { waitUntil: 'domcontentloaded' });
    await caseCard(page).waitFor(); await caseDecision('reviewing', 'در حال بررسی درخواست شما هستیم.');
    const invalid = await page.request.patch(`${api}/operations/organization/${caseId}/`, { headers: admin.headers, data: { status: 'resolved', response: '' } }); assert.equal(invalid.status(), 400);
    await caseDecision('resolved', responseText); await caseCard(page).getByText(responseText, { exact: true }).first().waitFor();
    const repeated = await page.request.patch(`${api}/operations/organization/${caseId}/`, { headers: admin.headers, data: { status: 'resolved', response: responseText } }); assert.equal(repeated.status(), 200);
    const notices = await buyer.page.request.get(api + '/operations/notifications/', { headers: buyer.headers }); assert.equal((await notices.json()).count, 2);
    await screenshotWidths(admin, [320, 390, 1440], 'admin-complaints');
    current = buyer; await buyer.page.goto(base + '/dashboard/buyer/complaints', { waitUntil: 'domcontentloaded' });
    await caseCard(buyer.page).getByText('رسیدگی‌شده', { exact: true }).waitFor(); await caseCard(buyer.page).getByText(responseText, { exact: true }).waitFor();
    await buyer.page.goto(base + '/dashboard/buyer/notifications', { waitUntil: 'domcontentloaded' });
    const notice = buyer.page.locator('article').filter({ hasText: subject + ': رسیدگی‌شده' });
    await notice.getByRole('button', { name: /مشاهده جزئیات/ }).click();
    const dialog = buyer.page.getByRole('dialog', { name: 'جزئیات اعلان' }); await dialog.getByText(responseText, { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'بستن', exact: true }).click();
    const privateNotice = await outsider.page.request.get(api + '/operations/notifications/', { headers: outsider.headers }); assert.equal((await privateNotice.json()).count, 0);
  });
  await step('human support request enters the admin inbox and remains private', async () => {
    current = buyer; const page = buyer.page; await page.setViewportSize({ width: 390, height: 900 });
    await page.getByRole('button', { name: 'پشتیبانی و چت', exact: true }).click(); await page.getByRole('button', { name: 'چت آنلاین', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'دستیار و پشتیبانی آزادگذر' });
    await dialog.getByLabel('نام و نام خانوادگی', { exact: true }).fill('متقاضی پشتیبانی ' + run);
    await dialog.getByLabel('شماره موبایل', { exact: true }).fill(fixture.users.buyer.phone);
    await dialog.getByLabel('موضوع درخواست', { exact: true }).fill('پرسش برای پشتیبان ' + run);
    const pending = page.waitForResponse(r => r.url().endsWith('/chat/support/') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'ثبت در صف پشتیبانی', exact: true }).click();
    const result = await pending; assert.equal(result.status(), 201); conversationId = (await result.json()).conversation_id;
    await dialog.getByText('پرسش برای پشتیبان ' + run, { exact: false }).waitFor();
    const denied = await outsider.page.request.get(`${api}/content/chat/?conversation_id=${conversationId}`, { headers: outsider.headers }); assert.equal(denied.status(), 404);
    const closeDenied = await outsider.page.request.post(api + '/content/chat/close/', { headers: outsider.headers, data: { conversation_id: conversationId } }); assert.equal(closeDenied.status(), 404);
    current = admin; await admin.page.goto(base + '/dashboard/admin/support', { waitUntil: 'domcontentloaded' });
    await admin.page.getByRole('button').filter({ hasText: 'متقاضی پشتیبانی ' + run }).click();
    await admin.page.getByRole('dialog').getByText('پرسش برای پشتیبان ' + run, { exact: true }).waitFor();
  });
  await step('admin reply reaches the open chat; minimizing preserves the conversation and messages align correctly', async () => {
    const page = admin.page, dialog = page.getByRole('dialog');
    await dialog.getByLabel('پاسخ پشتیبان', { exact: true }).fill(replyText);
    const pending = page.waitForResponse(r => r.url().endsWith(`/support/${conversationId}/reply/`) && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'ارسال پاسخ', exact: true }).click(); assert.equal((await pending).status(), 201);
    current = buyer; await buyer.page.bringToFront();
    const chat = buyer.page.getByRole('dialog', { name: 'دستیار و پشتیبانی آزادگذر' });
    await chat.getByText(replyText, { exact: false }).waitFor();
    const positions = await chat.evaluate(el => {
      const bubbles = [...el.querySelectorAll('div.whitespace-pre-wrap')];
      const user = bubbles.find(b => b.textContent.includes('پرسش برای پشتیبان'));
      const staff = bubbles.find(b => b.textContent.includes('پیام شما بررسی شد؛'));
      return { userRight: user.getBoundingClientRect().right, staffRight: staff.getBoundingClientRect().right };
    }); assert.ok(positions.userRight > positions.staffRight);
    await chat.getByRole('button', { name: 'کوچک‌کردن پنجره پشتیبانی', exact: true }).click();
    await buyer.page.getByRole('button', { name: 'پشتیبانی و چت', exact: true }).click(); await buyer.page.getByRole('button', { name: 'چت آنلاین', exact: true }).click();
    await chat.getByText(replyText, { exact: false }).waitFor();
    await buyer.page.screenshot({ path: out + '/support-mobile.png', fullPage: true });
  });
  await step('admin closes the chat with a visible reason; closed chats reject messages and explicit restart preserves the archive', async () => {
    current = admin; const page = admin.page, dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'بستن گفتگو', exact: true }).click(); await dialog.getByLabel('نتیجه رسیدگی', { exact: false }).fill(closingNote);
    const pending = page.waitForResponse(r => r.url().endsWith(`/support/${conversationId}/close/`) && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'تأیید پایان گفتگو', exact: true }).click(); assert.equal((await pending).status(), 200);
    current = buyer; await buyer.page.bringToFront(); const chat = buyer.page.getByRole('dialog', { name: 'دستیار و پشتیبانی آزادگذر' });
    await chat.getByText('این گفتگو پایان یافته است.', { exact: true }).waitFor(); await chat.getByText(closingNote, { exact: true }).waitFor();
    const denied = await buyer.page.request.post(api + '/content/chat/', { headers: buyer.headers, data: { conversation_id: conversationId, text: 'نباید دوباره باز شود' } }); assert.equal(denied.status(), 409);
    const restarted = buyer.page.waitForResponse(r => r.url().endsWith('/chat/start/') && r.request().method() === 'POST');
    await chat.getByRole('button', { name: 'شروع گفتگوی جدید', exact: true }).click(); const next = await restarted; assert.equal(next.status(), 200);
    const fresh = await next.json(); assert.notEqual(fresh.conversation_id, conversationId);
    const old = await buyer.page.request.get(`${api}/content/chat/?conversation_id=${conversationId}`, { headers: buyer.headers }); const history = await old.json(); assert.equal(history.status, 'closed'); assert.ok(history.messages.some(m => m.text === replyText));
    assert.equal(await buyer.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); assert.deepEqual(errors, []);
  });
} finally { await save(); if (browser) await browser.close(); if (fixture) console.log('CLEANUP ' + JSON.stringify(control('cleanup'))); }
