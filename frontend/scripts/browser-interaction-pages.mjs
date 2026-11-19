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
let buyer, seller;
const region = (p, name) => p.getByRole('region', { name, exact: true });
const list = p => region(p, 'فهرست گفتگوها');
const chat = p => region(p, 'پیام‌های گفتگو');
const visits = p => region(p, 'درخواست‌های بازدید');
const rows = p => list(p).locator('[data-conversation-id]');
const messages = p => chat(p).locator('[data-message-id]');
const cards = p => visits(p).locator('[data-slot="card"]');
async function countIs(p, name, selector, n) {
  await p.waitForFunction(({ name, selector, n }) => document.querySelector(`[aria-label="${name}"]`)?.querySelectorAll(selector).length === n, { name, selector, n });
}
async function login(name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    window.__interactionSockets = [];
    const Native = window.WebSocket;
    window.WebSocket = class extends Native { constructor(...args) { super(...args); window.__interactionSockets.push(this); } };
  });
  const p = await context.newPage(); p.setDefaultTimeout(90000);
  p.on('pageerror', error => errors.push(error.message));
  const config = p.waitForResponse(r => r.url().includes('/operations/public/'), { timeout: 120000 });
  await p.goto(base + '/login', { waitUntil: 'networkidle', timeout: 120000 });
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001');
  await p.getByLabel('شماره موبایل یا نام کاربری').fill('browser-window-' + name);
  await p.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await p.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  await p.waitForURL('**/dashboard/' + name);
  return p;
}
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (buyer) await buyer.screenshot({ path: 'artifacts/browser-audit/interactions-failure.png', fullPage: true }); throw error; }
}
async function ownerSend(text) {
  await seller.bringToFront();
  await chat(seller).getByRole('textbox', { name: 'متن پیام', exact: true }).fill(text);
  await chat(seller).getByRole('button', { name: 'ارسال', exact: true }).click();
  await chat(seller).getByText(text, { exact: true }).waitFor();
}
const stamp = Date.now();
try {
  buyer = await login('buyer'); seller = await login('seller');
  await buyer.getByRole('tab', { name: 'پیام‌ها', exact: true }).click();
  await seller.getByRole('tab', { name: 'پیام‌ها', exact: true }).click();
  await step('conversation and long-message history use bounded replaceable pages', async () => {
    await countIs(buyer, 'فهرست گفتگوها', '[data-conversation-id]', 20);
    await countIs(seller, 'فهرست گفتگوها', '[data-conversation-id]', 20);
    await list(buyer).getByText('● پیام‌های زنده فعال است', { exact: true }).waitFor();
    await rows(buyer).first().click(); await rows(seller).first().click();
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 50);
    await chat(buyer).getByRole('button', { name: 'پیام‌های قدیمی‌تر', exact: true }).click();
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 50);
    await chat(buyer).getByRole('button', { name: 'پیام‌های قدیمی‌تر', exact: true }).click();
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 5);
    await chat(buyer).getByRole('button', { name: 'نمایش جدیدترین پیام‌ها', exact: true }).click();
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 50);
  });
  await step('a lost send reply preserves draft and idempotency while real read receipts remain live', async () => {
    const text = 'ارسال با پاسخ گم‌شده ' + stamp;
    const id = await rows(buyer).first().getAttribute('data-conversation-id');
    const keys = []; let first = true;
    await buyer.route(`**/catalog/conversations/${id}/messages/`, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push(route.request().postDataJSON().client_message_id);
      if (first) {
        first = false;
        const actual = await route.fetch(); assert.equal(actual.status(), 201);
        await route.fulfill({ response: actual, status: 503, json: { detail: 'آزمون پاسخ گم‌شده پیام' } });
      } else await route.continue();
    });
    await buyer.bringToFront();
    await chat(buyer).getByRole('textbox', { name: 'متن پیام', exact: true }).fill(text);
    await chat(buyer).getByRole('button', { name: 'ارسال', exact: true }).click();
    await chat(buyer).getByRole('alert').filter({ hasText: 'آزمون پاسخ گم‌شده پیام' }).waitFor();
    assert.equal(await chat(buyer).getByRole('textbox', { name: 'متن پیام', exact: true }).inputValue(), text);
    await chat(buyer).getByRole('button', { name: 'ارسال', exact: true }).click();
    await buyer.waitForFunction(() => document.querySelector('textarea[aria-label="متن پیام"]')?.value === '');
    assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
    await seller.bringToFront();
    await chat(seller).getByText(text, { exact: true }).waitFor();
    await messages(buyer).filter({ hasText: text }).getByText(/خوانده شد/).waitFor();
    assert.equal(await messages(buyer).filter({ hasText: text }).count(), 1);
    assert.equal(await messages(buyer).count(), 50);
    await buyer.unroute(`**/catalog/conversations/${id}/messages/`);
  });
  await step('new messages do not grow an older window and latest view remains bounded', async () => {
    await chat(buyer).getByRole('button', { name: 'پیام‌های قدیمی‌تر', exact: true }).click();
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 50);
    const text = 'پیام زنده هنگام مطالعه تاریخچه ' + stamp;
    await ownerSend(text);
    await chat(buyer).getByRole('button', { name: 'پیام جدید؛ نمایش جدیدترین', exact: true }).waitFor();
    assert.equal(await messages(buyer).count(), 50);
    assert.equal(await chat(buyer).getByText(text, { exact: true }).count(), 0);
    await chat(buyer).getByRole('button', { name: 'پیام جدید؛ نمایش جدیدترین', exact: true }).click();
    await chat(buyer).getByText(text, { exact: true }).waitFor();
    assert.equal(await messages(buyer).count(), 50);
  });
  await step('page two stays at five conversations during live events and reconnect; selected draft survives', async () => {
    await chat(buyer).getByRole('textbox', { name: 'متن پیام', exact: true }).fill('پیش‌نویس حفظ شود');
    await list(buyer).getByRole('button', { name: 'بعدی', exact: true }).click();
    await countIs(buyer, 'فهرست گفتگوها', '[data-conversation-id]', 5);
    await ownerSend('پیام زنده در صفحه دوم گفتگوها ' + stamp);
    await chat(buyer).getByText('پیام زنده در صفحه دوم گفتگوها ' + stamp, { exact: true }).waitFor();
    await buyer.evaluate(() => window.__interactionSockets.find(s => s.url.includes('/ws/catalog/messages/') && s.readyState === WebSocket.OPEN)?.close());
    await list(buyer).getByText('اتصال زنده قطع است؛ در حال تلاش دوباره', { exact: true }).waitFor();
    await list(buyer).getByText('● پیام‌های زنده فعال است', { exact: true }).waitFor();
    await countIs(buyer, 'فهرست گفتگوها', '[data-conversation-id]', 5);
    assert.equal(await chat(buyer).getByRole('textbox', { name: 'متن پیام', exact: true }).inputValue(), 'پیش‌نویس حفظ شود');
    await buyer.screenshot({ path: 'artifacts/browser-audit/conversations-pages-desktop.png', fullPage: true });
  });
  await step('rapid conversation changes cancel old reads; current message request can retry', async () => {
    const stale = await rows(buyer).first().getAttribute('data-conversation-id');
    const selected = await rows(buyer).nth(1).getAttribute('data-conversation-id');
    const pattern = `**/catalog/conversations/${stale}/messages/?**`;
    await buyer.route(pattern, async route => { await new Promise(resolve => setTimeout(resolve, 2000)); await route.continue().catch(() => {}); });
    const requested = buyer.waitForRequest(r => r.url().includes(`/conversations/${stale}/messages/`));
    const cancelled = buyer.waitForEvent('requestfailed', { predicate: r => r.url().includes(`/conversations/${stale}/messages/`) });
    await rows(buyer).first().click(); await requested;
    await rows(buyer).nth(1).click(); await cancelled;
    await buyer.unroute(pattern);
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 1);
    assert.equal(await buyer.locator(`[data-conversation-id="${selected}"]`).getAttribute('aria-pressed'), 'true');
    const failed = `**/catalog/conversations/${selected}/messages/?**`;
    await buyer.route(failed, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"آزمون خطای خواندن"}' }));
    await chat(buyer).getByRole('button', { name: 'به‌روزرسانی پیام‌ها', exact: true }).click();
    await chat(buyer).getByRole('alert').filter({ hasText: 'آزمون خطای خواندن' }).waitFor();
    await buyer.unroute(failed);
    await chat(buyer).getByRole('button', { name: 'به‌روزرسانی پیام‌ها', exact: true }).click();
    await buyer.waitForFunction(() => !document.querySelector('[aria-label="پیام‌های گفتگو"] [role="alert"]'));
  });
  await step('leaving the chat aborts reads and closes its socket', async () => {
    const selected = await list(buyer).locator('[aria-pressed="true"]').getAttribute('data-conversation-id');
    const pattern = `**/catalog/conversations/${selected}/messages/?**`;
    await buyer.route(pattern, async route => { await new Promise(resolve => setTimeout(resolve, 2000)); await route.continue().catch(() => {}); });
    const requested = buyer.waitForRequest(r => r.url().includes(`/conversations/${selected}/messages/`));
    const cancelled = buyer.waitForEvent('requestfailed', { predicate: r => r.url().includes(`/conversations/${selected}/messages/`) });
    await chat(buyer).getByRole('button', { name: 'به‌روزرسانی پیام‌ها', exact: true }).click(); await requested;
    await buyer.getByRole('tab', { name: 'درخواست‌های من', exact: true }).click(); await cancelled;
    await buyer.unroute(pattern);
    await buyer.waitForFunction(() => window.__interactionSockets.filter(s => s.url.includes('/ws/catalog/messages/')).every(s => s.readyState !== WebSocket.OPEN));
  });
  await step('buyer visits replace pages and cancellation persists on page two', async () => {
    await countIs(buyer, 'درخواست‌های بازدید', '[data-slot="card"]', 20);
    await visits(buyer).getByRole('button', { name: 'بعدی', exact: true }).click();
    await countIs(buyer, 'درخواست‌های بازدید', '[data-slot="card"]', 5);
    await cards(buyer).first().getByRole('button', { name: 'لغو درخواست', exact: true }).click();
    await buyer.getByRole('dialog').getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await cards(buyer).first().getByText('لغوشده', { exact: true }).waitFor();
    assert.equal(await cards(buyer).count(), 5);
    await visits(buyer).getByRole('button', { name: 'قبلی', exact: true }).click();
    await countIs(buyer, 'درخواست‌های بازدید', '[data-slot="card"]', 20);
  });
  await step('seller confirms a page-two visit without losing note or growing rows', async () => {
    await seller.getByRole('tab', { name: 'درخواست‌های بازدید', exact: true }).click();
    await countIs(seller, 'درخواست‌های بازدید', '[data-slot="card"]', 20);
    await visits(seller).getByRole('button', { name: 'بعدی', exact: true }).click();
    await countIs(seller, 'درخواست‌های بازدید', '[data-slot="card"]', 5);
    await visits(seller).getByRole('button', { name: 'تأیید', exact: true }).first().click();
    await seller.getByLabel('توضیح برای متقاضی', { exact: false }).fill('زمان بازدید تأیید شد ' + stamp);
    await seller.getByRole('dialog').getByRole('button', { name: 'ثبت تصمیم', exact: true }).click();
    await visits(seller).getByText('پاسخ مالک: زمان بازدید تأیید شد ' + stamp, { exact: true }).waitFor();
    assert.equal(await cards(seller).count(), 5);
    await seller.setViewportSize({ width: 390, height: 1000 });
    assert.equal(await seller.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    await seller.screenshot({ path: 'artifacts/browser-audit/visits-owner-mobile.png', fullPage: true });
  });
  await step('failed visit cursor retries itself and leaving the tab aborts it on mobile', async () => {
    const pattern = '**/service-requests/visits/mine/?**';
    await buyer.route(pattern, route => new URL(route.request().url()).searchParams.has('cursor') ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"آزمون خطای بازدید"}' }) : route.continue());
    await visits(buyer).getByRole('button', { name: 'بعدی', exact: true }).click();
    await visits(buyer).getByRole('button', { name: 'تلاش دوباره', exact: true }).waitFor();
    await buyer.unroute(pattern);
    await visits(buyer).getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await countIs(buyer, 'درخواست‌های بازدید', '[data-slot="card"]', 5);
    await buyer.setViewportSize({ width: 390, height: 1000 });
    assert.equal(await buyer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    await buyer.screenshot({ path: 'artifacts/browser-audit/visits-buyer-mobile.png', fullPage: true });
    await buyer.route(pattern, async route => { await new Promise(resolve => setTimeout(resolve, 2000)); await route.continue().catch(() => {}); });
    const requested = buyer.waitForRequest(r => r.url().includes('/service-requests/visits/mine/'));
    const cancelled = buyer.waitForEvent('requestfailed', { predicate: r => r.url().includes('/service-requests/visits/mine/') });
    await visits(buyer).getByRole('button', { name: 'قبلی', exact: true }).click(); await requested;
    await buyer.getByRole('tab', { name: 'پیام‌ها', exact: true }).click(); await cancelled;
    await buyer.unroute(pattern);
  });
  await step('mobile chat remains within the viewport with one bounded message page', async () => {
    await countIs(buyer, 'فهرست گفتگوها', '[data-conversation-id]', 20);
    await rows(buyer).first().click();
    await countIs(buyer, 'پیام‌های گفتگو', '[data-message-id]', 50);
    assert.equal(await buyer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    await buyer.screenshot({ path: 'artifacts/browser-audit/conversations-pages-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/interaction-pages-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
