import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1', out = 'artifacts/auctions-journey';
await mkdir(out, { recursive: true });
const run = String(Date.now()), results = [], errors = [];
let fixture, current, browser, buyer, rival, seller, admin, replayKey;
function control(action, id) {
  const args = ['exec', '-e', 'AUCTION_JOURNEY_RUN=' + run, '-e', 'AUCTION_JOURNEY_ACTION=' + action];
  if (id) args.push('-e', 'AUCTION_JOURNEY_ID=' + id);
  args.push('karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', "exec(open('tests/browser_auctions_fixture.py',encoding='utf-8').read())");
  const output = execFileSync('docker', args, { encoding: 'utf8', timeout: 45000 });
  return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}
async function save() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, run, auctions: fixture?.auctions }, null, 2)); }
async function step(name, fn) {
  try { await fn(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (current) { await current.page.screenshot({ path: out + '/failure.png', fullPage: true }); console.log((await current.page.locator('main').first().innerText()).slice(-3200)); } throw error; }
  finally { await save(); }
}
async function login(role, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', error => errors.push({ role, message: error.message }));
  const cfg = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' }); assert.equal(new URL((await cfg).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill(fixture.users[role].username);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 200); const data = await response.json();
  await page.waitForURL('**/dashboard/' + (role === 'rival' ? 'buyer' : role));
  return { context, page, headers: { Authorization: 'Bearer ' + data.access } };
}
async function wallet(user) {
  const response = await user.page.request.get(api + '/operations/wallet/', { headers: user.headers }); assert.equal(response.status(), 200); return response.json();
}
async function balances(user, available, held, credit = 0) {
  const data = await wallet(user);
  assert.deepEqual([data.available, data.held, data.initial_credit, data.sandbox_credit], [String(available), String(held), '20000000', String(credit)]);
}
async function openAuction(user, id) {
  current = user; await user.page.goto(base + '/auctions/' + id, { waitUntil: 'domcontentloaded' });
  await user.page.getByRole('heading', { name: /AuctionJourney/ }).waitFor();
}
async function reviewBid(page, amount) {
  await page.getByLabel('مبلغ پیشنهادی شما به تومان', { exact: true }).fill(amount);
  await page.getByRole('checkbox', { name: /^مبلغ پیشنهادی‌ام/ }).check();
  await page.getByRole('button', { name: 'ثبت پیشنهاد', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'تأیید مبلغ پیشنهادی' });
  await dialog.waitFor();
  return dialog;
}
async function bid(user, id, amount, expected = 201) {
  await openAuction(user, id); const dialog = await reviewBid(user.page, amount);
  const pending = user.page.waitForResponse(r => r.url().endsWith(`/auctions/${id}/bids/`) && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'تأیید و ثبت پیشنهاد', exact: true }).click();
  const response = await pending; assert.equal(response.status(), expected, await response.text()); return response.json();
}
const managed = id => admin.page.locator('article').filter({ has: admin.page.getByRole('heading', { name: new RegExp('#' + id + '$') }) });
async function adminDecision(id, action) {
  current = admin; await admin.page.goto(base + '/dashboard/admin/auctions', { waitUntil: 'domcontentloaded' });
  const card = managed(id); await card.getByRole('button', { name: action, exact: true }).click();
  const pending = admin.page.waitForResponse(r => r.url().endsWith(`/auctions/admin/${id}/`) && r.request().method() === 'PATCH');
  await card.getByRole('button', { name: 'تأیید', exact: true }).click(); assert.equal((await pending).status(), 204);
}
try {
  fixture = control('seed');
  browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
  buyer = await login('buyer', 390); rival = await login('rival', 1440); seller = await login('seller', 1440); admin = await login('admin', 1440);
  const [first, second] = fixture.auctions;
  await step('admin sets the deposit before the auction; editing is rejected after it starts', async () => {
    current = admin; const page = admin.page; await page.goto(base + '/dashboard/admin/auctions', { waitUntil: 'domcontentloaded' });
    const card = managed(first); await card.getByRole('button', { name: 'تغییر بیعانه', exact: true }).click();
    await card.getByRole('textbox').fill('۸۰۰۰۰۰۰');
    const pending = page.waitForResponse(r => r.url().endsWith(`/auctions/admin/${first}/`) && r.request().method() === 'PATCH');
    await card.getByRole('button', { name: 'ذخیره بیعانه', exact: true }).click(); assert.equal((await pending).status(), 204);
    control('start', first); control('start', second);
    const denied = await page.request.patch(`${api}/catalog/auctions/admin/${first}/`, { headers: admin.headers, data: { deposit_amount: 7000000 } }); assert.equal(denied.status(), 409);
    await balances(buyer, 20000000, 0);
  });
  await step('a lost successful bid response retries the same offer without duplicate bid or deposit', async () => {
    await openAuction(buyer, first); const page = buyer.page, path = `**/catalog/auctions/${first}/bids/`;
    await page.route(path, async route => {
      replayKey = route.request().headers()['idempotency-key']; const saved = await route.fetch(); assert.equal(saved.status(), 201);
      await route.fulfill({ status: 503, json: { detail: 'پاسخ پیشنهاد آزمایشی گم شد' } });
    });
    const refreshed = page.waitForResponse(async r => r.url().endsWith(`/auctions/${first}/`) && r.request().method() === 'GET' && (await r.json()).bid_count === 1);
    let dialog = await reviewBid(page, '۱۰۰۰۰۰۰'); await dialog.getByRole('button', { name: 'تأیید و ثبت پیشنهاد', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'پاسخ پیشنهاد آزمایشی گم شد' }).waitFor(); await page.unroute(path);
    await refreshed;
    dialog = await reviewBid(page, '۱۰۰۰۰۰۰');
    const pending = page.waitForResponse(r => r.url().endsWith(`/auctions/${first}/bids/`) && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'تأیید و ثبت پیشنهاد', exact: true }).evaluate(el => { el.click(); el.click(); });
    const response = await pending; assert.equal(response.status(), 200); assert.equal(response.request().headers()['idempotency-key'], replayKey);
    await balances(buyer, 12000000, 8000000);
    const detail = await page.request.get(`${api}/catalog/auctions/${first}/`); assert.equal((await detail.json()).bid_count, 1);
    const own = await seller.page.request.post(`${api}/catalog/auctions/${first}/bids/`, { headers: { ...seller.headers, 'Idempotency-Key': crypto.randomUUID() }, data: { amount: '1100000', accepted_rules: true } }); assert.equal(own.status(), 403);
  });
  await step('insufficient deposit prevents a bid and leaves the auction unchanged', async () => {
    const data = await bid(buyer, second, '۱۰۰۰۰۰۰', 409); assert.match(data.detail, /موجودی/);
    await balances(buyer, 12000000, 8000000);
    const detail = await buyer.page.request.get(`${api}/catalog/auctions/${second}/`); assert.equal((await detail.json()).bid_count, 0);
  });
  await step('sandbox top-up retries safely, cancellation adds nothing, and a second deposit can be reserved', async () => {
    current = buyer; const page = buyer.page; await page.goto(base + '/wallet', { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'مبلغ به تومان', exact: true }).fill('۲۰۰۰۰۰۰');
    let pending = page.waitForResponse(r => r.url().endsWith('/wallet/topups/') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'شروع شارژ آزمایشی', exact: true }).click(); assert.equal((await pending).status(), 201);
    let dialog = page.getByRole('dialog', { name: /درگاه آزمایشی/ });
    await page.route('**/wallet/topups/*/finish/', async route => {
      const saved = await route.fetch(); assert.equal(saved.status(), 200); await route.fulfill({ status: 503, json: { detail: 'پاسخ شارژ آزمایشی گم شد' } });
    });
    await dialog.getByRole('button', { name: 'شبیه‌سازی پرداخت موفق', exact: true }).click();
    await dialog.getByRole('alert').waitFor(); await page.unroute('**/wallet/topups/*/finish/');
    pending = page.waitForResponse(r => r.url().includes('/finish/') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'شبیه‌سازی پرداخت موفق', exact: true }).click(); assert.equal((await pending).status(), 200);
    await balances(buyer, 14000000, 8000000, 2000000);
    await page.getByRole('textbox', { name: 'مبلغ به تومان', exact: true }).fill('۳۰۰۰۰۰۰');
    pending = page.waitForResponse(r => r.url().endsWith('/wallet/topups/') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'شروع شارژ آزمایشی', exact: true }).click(); await pending;
    dialog = page.getByRole('dialog', { name: /درگاه آزمایشی/ });
    pending = page.waitForResponse(r => r.url().includes('/finish/') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'لغو پرداخت آزمایشی', exact: true }).click(); assert.equal((await pending).status(), 200);
    await balances(buyer, 14000000, 8000000, 2000000);
    await bid(buyer, second, '۱۰۰۰۰۰۰'); await balances(buyer, 1000000, 21000000, 2000000);
    const data = await wallet(buyer); assert.deepEqual(data.topups.map(t => t.status).sort(), ['cancelled', 'succeeded']);
  });
  await step('a competing bidder wins; ending releases each deposit exactly once and keeps the other hold', async () => {
    await bid(rival, first, '۱۱۰۰۰۰۰'); await balances(rival, 12000000, 8000000);
    assert.deepEqual(control('end', first), { finalized: true, repeated: false });
    await balances(buyer, 9000000, 13000000, 2000000); await balances(rival, 20000000, 0);
    await openAuction(buyer, first); await buyer.page.getByText('نتیجهٔ مزایده · منتظر تأیید', { exact: true }).waitFor();
    assert.equal(await buyer.page.getByRole('button', { name: 'ثبت پیشنهاد', exact: true }).count(), 0);
    await buyer.page.goto(base + '/dashboard/buyer/auctions', { waitUntil: 'domcontentloaded' });
    await buyer.page.locator('article').filter({ hasText: 'AuctionJourney ' + run + ' 0' }).getByText('پیشنهاد دیگری برنده شد', { exact: true }).waitFor();
    current = rival; await rival.page.goto(base + '/dashboard/buyer/auctions', { waitUntil: 'domcontentloaded' });
    await rival.page.locator('article').filter({ hasText: 'AuctionJourney ' + run + ' 0' }).getByText('شما برنده شدید', { exact: true }).waitFor();
  });
  await step('admin confirms both parties; reputation, points and notifications are awarded once', async () => {
    const profile = id => `${api}/catalog/auctions/profiles/${id}/`;
    await adminDecision(first, 'تأیید خریدار');
    let data = await (await admin.page.request.get(profile(fixture.users.rival.id))).json(); assert.equal(data.purchases, 0);
    await adminDecision(first, 'تأیید فروشنده');
    for (let i = 0; i < 2; i++) { const repeated = await admin.page.request.patch(`${api}/catalog/auctions/admin/${first}/`, { headers: admin.headers, data: { confirm_party: 'seller' } }); assert.equal(repeated.status(), 204); }
    data = await (await admin.page.request.get(profile(fixture.users.rival.id))).json(); assert.equal(data.purchases, 1);
    data = await (await admin.page.request.get(profile(fixture.users.seller.id))).json(); assert.equal(data.sales, 1);
    const points = await (await rival.page.request.get(api + '/auth/referrals/points/', { headers: rival.headers })).json(); assert.equal(points.results.filter(p => p.reason === 'auction_purchase').length, 1);
    const notices = await (await rival.page.request.get(api + '/operations/notifications/', { headers: rival.headers })).json(); assert.equal(notices.results.filter(n => n.auction_id === first).length, 2);
    await balances(rival, 20000000, 0); await balances(seller, 20000000, 0);
  });
  await step('a cancelled trade releases its deposit and does not increase reputation', async () => {
    assert.deepEqual(control('end', second), { finalized: true, repeated: false });
    await adminDecision(second, 'لغو معامله'); await balances(buyer, 22000000, 0, 2000000);
    const profile = await buyer.page.request.get(`${api}/catalog/auctions/profiles/${fixture.users.buyer.id}/`, { headers: buyer.headers }); assert.equal((await profile.json()).purchases, 0);
    current = buyer; await buyer.page.goto(base + '/wallet', { waitUntil: 'domcontentloaded' });
    await buyer.page.getByText('ودیعهٔ مسدودشده', { exact: true }).waitFor();
    assert.equal(await buyer.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); assert.deepEqual(errors, []);
  });
} finally {
  await save(); if (browser) await browser.close();
  if (fixture) { const cleanup = control('cleanup'); console.log('CLEANUP ' + JSON.stringify(cleanup)); }
}
