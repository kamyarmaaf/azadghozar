import { pathToFileURL } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1';
const out = 'artifacts/buyer-journey'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const stamp = Date.now(), model = 'JourneyCamry ' + stamp, results = [], errors = [];
let seller, buyer, current, listingId, conversationId, visit, availabilityDate;
async function report() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, model, listingId, conversationId, visitId: visit?.id }, null, 2)); }
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (current) { await current.page.screenshot({ path: out + '/failure.png', fullPage: true }); if (await current.page.locator('main').count()) console.log((await current.page.locator('main').first().innerText()).slice(-2600)); } throw error; }
  finally { await report(); }
}
async function credentials(role) {
  const response = await fetch(api + '/auth/login/password/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'browser-audit-' + role, password: 'Browser-Fixture-2026!' }) });
  assert.equal(response.status, 200); const data = await response.json(); return { Authorization: 'Bearer ' + data.access };
}
async function login(role, width) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', error => errors.push({ role, message: error.message }));
  const config = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-' + role);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 200); const data = await response.json();
  await page.waitForURL('**/dashboard/' + role);
  return { context, page, headers: { Authorization: 'Bearer ' + data.access } };
}
const visitCard = (page, id) => page.locator('[data-slot="card"]').filter({ hasText: id.slice(0, 8) }).last();
async function goDetail() { current = buyer; await buyer.page.goto(base + '/cars/' + listingId, { waitUntil: 'domcontentloaded' }); await buyer.page.getByRole('heading', { name: new RegExp(model) }).waitFor(); }
async function send(page, text) {
  await page.getByRole('textbox', { name: 'متن پیام', exact: true }).fill(text);
  const pending = page.waitForResponse(r => r.url().includes('/messages/') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'ارسال', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 201); return response.json();
}
async function reserve({ retry = false } = {}) {
  await goDetail(); const page = buyer.page;
  await page.getByRole('button', { name: 'تاریخ بازدید', exact: true }).click();
  const calendar = page.getByRole('dialog', { name: 'انتخاب تاریخ بازدید' });
  await calendar.getByRole('button', { name: 'ماه بعد', exact: true }).click();
  const availability = page.waitForResponse(r => r.url().includes('/visits/availability/'));
  await calendar.locator('button[class*="group/day"]:not([disabled])').first().click();
  const response = await availability; assert.equal(response.status(), 200); availabilityDate = (await response.json()).date;
  const slot = page.getByRole('button', { name: '۹:۰۰ - ۱۰:۰۰', exact: true }); await slot.click();
  await page.getByRole('textbox', { name: 'نام و نام خانوادگی', exact: true }).fill('خریدار بازدید ' + stamp);
  await page.getByRole('textbox', { name: 'شماره موبایل', exact: true }).fill('09120000092');
  const submit = page.getByRole('button', { name: 'رزرو بازدید', exact: true });
  if (retry) {
    await page.route('**/service-requests/visits/', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { detail: 'خطای آزمایشی رزرو' } }) : r.continue());
    await submit.click(); await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی رزرو' }).waitFor();
    assert.equal(await slot.getAttribute('aria-pressed'), 'true'); await page.unroute('**/service-requests/visits/');
  }
  let posts = 0; const listener = r => { if (r.url().endsWith('/service-requests/visits/') && r.method() === 'POST') posts++; }; page.on('request', listener);
  const pending = page.waitForResponse(r => r.url().endsWith('/service-requests/visits/') && r.request().method() === 'POST');
  await submit.evaluate(el => { el.click(); el.click(); });
  const saved = await pending; assert.equal(saved.status(), 201, await saved.text()); visit = await saved.json();
  await page.getByRole('heading', { name: 'درخواست شما ثبت شد', exact: true }).waitFor(); page.off('request', listener);
  assert.equal(posts, 1); assert.equal(visit.status, 'pending');
  await page.getByRole('dialog').getByText(visit.id.slice(0, 8), { exact: true }).waitFor();
  assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', hour12: false }).format(new Date(visit.scheduled_for)), '09');
}
async function ownerDecision(status, note) {
  current = seller; const page = seller.page;
  await page.goto(base + '/dashboard/seller/visits', { waitUntil: 'domcontentloaded' });
  const card = visitCard(page, visit.id);
  await card.getByRole('button', { name: status === 'confirmed' ? 'تأیید' : 'رد', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /توضیح برای متقاضی/ }).fill(note);
  const pending = page.waitForResponse(r => r.url().endsWith(`/visits/managed/${visit.id}/`) && r.request().method() === 'PATCH');
  await dialog.getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 200); assert.equal((await response.json()).status, status);
}
try {
  seller = await login('seller', 1440); buyer = await login('buyer', 390); current = buyer;
  const adminHeaders = await credentials('admin'), outsiderHeaders = await credentials('employee');
  await step('prepare an isolated published vehicle through real listing APIs', async () => {
    const form = new FormData();
    const fields = { brand_name: 'Toyota', model_name: model, trim_name: 'XSE', production_year: 2024, plate_type: 'national', province: 'تهران', city: 'تهران', color: 'سفید', body_type: 'سدان', engine_description: '2500 cc', transmission: 'automatic', fuel_type: 'gasoline', drivetrain: 'fwd', mileage: 12000, condition: 'clean_used', body_condition: 'no_paint', chassis_condition: 'sealed', engine_condition: 'healthy', insurance_months: 8, ownership_status: 'owner', description: 'Browser buyer journey fixture ' + stamp, price_type: 'negotiable', price: 5000000000, trade_possible: false, contact_number: '09120000091', contact_preference: 'both' };
    for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
    const image = await readFile('public/images/body-types-premium.webp');
    for (let i = 0; i < 5; i++) form.append('images', new Blob([image], { type: 'image/webp' }), `journey-${i}.webp`);
    const response = await fetch(api + '/catalog/listings/', { method: 'POST', headers: seller.headers, body: form });
    assert.equal(response.status, 201, await response.clone().text()); listingId = (await response.json()).id;
    const approved = await fetch(`${api}/catalog/listings/${listingId}/approve/`, { method: 'POST', headers: { ...adminHeaders, 'Content-Type': 'application/json' }, body: '{"campaign":"regular"}' }); assert.equal(approved.status, 200);
  });
  await step('favorite persists after reload, stays private and can be removed from the real list', async () => {
    await goDetail(); const page = buyer.page;
    const heart = page.getByRole('button', { name: 'علاقه‌مندی', exact: true });
    const pending = page.waitForResponse(r => r.url().includes('/catalog/favorites/') && r.request().method() === 'POST');
    await heart.click(); assert.equal((await pending).status(), 201);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('button[aria-label="علاقه‌مندی"]')?.getAttribute('aria-pressed') === 'true');
    const privateList = await buyer.context.request.get(api + '/catalog/favorites/', { headers: outsiderHeaders });
    assert.ok(!(await privateList.json()).results.some(item => item.listing.id === listingId));
    await page.goto(base + '/favorites', { waitUntil: 'domcontentloaded' });
    const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole('heading', { name: new RegExp(model) }) });
    const removed = page.waitForResponse(r => r.url().includes('/catalog/favorites/') && r.request().method() === 'DELETE');
    await card.getByRole('button', { name: 'حذف از علاقه‌مندی‌ها', exact: true }).click(); assert.equal((await removed).status(), 204);
    await page.getByRole('heading', { name: new RegExp(model) }).waitFor({ state: 'hidden' }); await goDetail();
    await page.waitForFunction(() => document.querySelector('button[aria-label="علاقه‌مندی"]')?.getAttribute('aria-pressed') === 'false');
  });
  const firstText = 'پرسش خریدار درباره بازدید ' + stamp, replyText = 'پاسخ فروشنده برای هماهنگی ' + stamp;
  await step('buyer message retries safely, persists and is private', async () => {
    const page = buyer.page; await page.getByRole('button', { name: 'پیام به صاحب آگهی', exact: true }).click();
    await page.getByRole('dialog').getByText('● پیام‌های زنده فعال است', { exact: true }).waitFor();
    const box = page.getByRole('textbox', { name: 'متن پیام', exact: true }); await box.fill(firstText);
    await page.route('**/catalog/conversations/*/messages/', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ارسال پیام' } }) : r.continue());
    await page.getByRole('button', { name: 'ارسال', exact: true }).click(); await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی ارسال پیام' }).waitFor();
    assert.equal(await box.inputValue(), firstText); await page.unroute('**/catalog/conversations/*/messages/');
    const pending = page.waitForResponse(r => r.url().includes('/messages/') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'ارسال', exact: true }).evaluate(el => { el.click(); el.click(); });
    const response = await pending; assert.equal(response.status(), 201); conversationId = Number(response.url().match(/conversations\/(\d+)/)[1]);
    const message = await response.json(); await page.locator(`[data-message-id="${message.id}"]`).waitFor();
    assert.equal(await page.locator(`[data-message-id="${message.id}"]`).count(), 1);
    for (const suffix of ['messages/', 'read/']) {
      const url = `${api}/catalog/conversations/${conversationId}/${suffix}`;
      const hidden = suffix === 'messages/' ? await buyer.context.request.get(url, { headers: outsiderHeaders }) : await buyer.context.request.post(url, { headers: outsiderHeaders, data: { up_to_message_id: message.id } });
      assert.ok([403, 404].includes(hidden.status()));
    }
    const list = await seller.context.request.get(api + '/catalog/conversations/', { headers: seller.headers });
    assert.equal((await list.json()).results.find(item => item.id === conversationId).unread_count, 1);
  });
  await step('seller reads and replies; buyer receives the reply without reload', async () => {
    current = seller; const page = seller.page; await page.bringToFront();
    await page.goto(base + '/dashboard/seller/messages', { waitUntil: 'domcontentloaded' });
    await page.getByText('● پیام‌های زنده فعال است', { exact: true }).waitFor();
    const read = page.waitForResponse(r => r.url().endsWith(`/conversations/${conversationId}/read/`) && r.request().method() === 'POST');
    await page.locator(`[data-conversation-id="${conversationId}"]`).click(); await page.getByText(firstText, { exact: true }).last().waitFor();
    await page.getByRole('textbox', { name: 'متن پیام', exact: true }).click();
    assert.equal((await read).status(), 200);
    await send(page, replyText); await buyer.page.getByText(replyText, { exact: true }).last().waitFor();
    current = buyer; await buyer.page.bringToFront();
    await buyer.page.reload({ waitUntil: 'domcontentloaded' }); await buyer.page.getByRole('button', { name: 'پیام به صاحب آگهی', exact: true }).click();
    await buyer.page.getByText(replyText, { exact: true }).last().waitFor();
    const messages = await buyer.context.request.get(`${api}/catalog/conversations/${conversationId}/messages/`, { headers: buyer.headers });
    assert.equal((await messages.json()).count, 2);
    await buyer.page.keyboard.press('Escape');
  });
  await step('Jalali booking produces a real tracking code and prevents slot conflicts', async () => {
    await reserve({ retry: true });
    const availability = await buyer.context.request.get(`${api}/service-requests/visits/availability/?listing=${listingId}&date=${availabilityDate}`);
    assert.ok((await availability.json()).unavailable_hours.includes(9));
    const duplicate = await buyer.context.request.post(api + '/service-requests/visits/', { headers: outsiderHeaders, data: { listing: listingId, scheduled_for: visit.scheduled_for, contact_name: 'متقاضی دیگر', contact_phone: '09120000095' } });
    assert.ok([400, 409].includes(duplicate.status()));
    const denied = await buyer.context.request.patch(`${api}/service-requests/visits/managed/${visit.id}/`, { headers: buyer.headers, data: { status: 'confirmed' } }); assert.ok([403, 404].includes(denied.status()));
    const outsider = await buyer.context.request.get(api + '/service-requests/visits/mine/', { headers: outsiderHeaders });
    assert.ok(!(await outsider.json()).results.some(item => item.id === visit.id));
  });
  await step('owner confirms with note; buyer sees confirmation and can cancel it', async () => {
    const note = 'هماهنگی بازدید تأیید شد ' + stamp; await ownerDecision('confirmed', note);
    const early = await seller.context.request.patch(`${api}/service-requests/visits/managed/${visit.id}/`, { headers: seller.headers, data: { status: 'completed' } }); assert.equal(early.status(), 400);
    current = buyer; const page = buyer.page; await page.goto(base + '/dashboard/buyer/requests', { waitUntil: 'domcontentloaded' });
    const card = visitCard(page, visit.id); await card.getByText('تأییدشده', { exact: true }).waitFor(); await card.getByText('پاسخ مالک: ' + note, { exact: true }).waitFor();
    await card.getByRole('button', { name: 'لغو درخواست', exact: true }).click();
    const cancelled = page.waitForResponse(r => r.url().endsWith(`/visits/mine/${visit.id}/cancel/`));
    await page.getByRole('dialog').getByRole('button', { name: 'ثبت تصمیم', exact: true }).click(); assert.equal((await cancelled).status(), 200);
    await card.getByText('لغوشده', { exact: true }).waitFor();
    const availability = await page.request.get(`${api}/service-requests/visits/availability/?listing=${listingId}&date=${availabilityDate}`); assert.ok(!(await availability.json()).unavailable_hours.includes(9));
  });
  await step('cancelled slot can be rebooked and rejection reason reaches the buyer', async () => {
    await reserve(); const note = 'زمان دیگری برای بازدید انتخاب کنید ' + stamp; await ownerDecision('rejected', note);
    current = buyer; await buyer.page.goto(base + '/dashboard/buyer/requests', { waitUntil: 'domcontentloaded' });
    const card = visitCard(buyer.page, visit.id); await card.getByText('ردشده', { exact: true }).waitFor(); await card.getByText('پاسخ مالک: ' + note, { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  });
} finally { await report(); await browser.close(); }
