import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Browser UI uses a separate context, and every frontend API call is redirected
// to the isolated DB. Never sign in with or mutate an existing user's account.
const base = process.env.BROWSER_BASE_URL || 'http://localhost:3002';
assert.ok(['http://localhost:3002', 'http://localhost:3004'].includes(base));
const api = 'http://localhost:8001/api/v1';
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/plans-browser.json', 'utf8'));
assert.ok(fixture.prefix.startsWith('plans-browser-'));
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const image = fixture.image ? Buffer.from(fixture.image, 'base64') : await readFile('public/images/body-types-premium.webp');
const previous = process.env.PLAN_BROWSER_RESUME ? JSON.parse(await readFile('artifacts/browser-audit/plans-results.json', 'utf8')) : null;
const results = previous ? previous.results.filter(r => r.passed) : [], errors = [];
let activePage;
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, action) {
  if (results.some(r => r.name === name && r.passed)) return;
  try { await action(); results.push({ name, passed: true }); console.log('PASS '+name); }
  catch (error) {
    results.push({ name, passed: false, error: error.message });
    if (activePage) {
      await activePage.screenshot({ path: 'artifacts/browser-audit/plans-failure.png', fullPage: true });
      console.error((await activePage.locator('main').innerText()).slice(-3500));
    }
    throw error;
  } finally {
    await writeFile('artifacts/browser-audit/plans-results.json', JSON.stringify({ results, errors }, null, 2));
  }
}
async function session(tier) {
  const auth = fixture[tier];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  async function refresh() {
    const r = await context.request.post(api+'/auth/token/refresh/', { data: { refresh: auth.refresh } });
    assert.equal(r.status(), 200, 'Fixture token refresh failed');
    const tokens = await r.json(); auth.access = tokens.access;
    if (tokens.refresh) auth.refresh = tokens.refresh;
  }
  await refresh();
  await context.route('http://localhost:8000/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    } });
    return route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  await context.addInitScript(auth => {
    localStorage.setItem('azadgozar-access-token', auth.access);
    localStorage.setItem('azadgozar-refresh-token', auth.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: {
      id: auth.id, name: 'آزمون پلن', role: auth.role, phoneNumber: auth.phone,
      dashboardPage: auth.role === 'buyer' ? 'buyer-dashboard' : `${auth.role}-dashboard`, avatar: 'آ',
    } }, version: 0 }));
  }, auth);
  const page = await context.newPage(); page.setDefaultTimeout(60_000);
  page.on('pageerror', error => errors.push(error.message));
  activePage = page;
  const headers = { Authorization: `Bearer ${auth.access}` };
  async function json(path, method = 'GET', data, key) {
    let response = await context.request.fetch(api+path, { method, headers: { ...headers, Authorization: `Bearer ${auth.access}`, ...(key ? { 'Idempotency-Key': key } : {}) }, data });
    if (response.status() === 401) {
      await refresh();
      response = await context.request.fetch(api+path, { method, headers: { ...headers, Authorization: `Bearer ${auth.access}`, ...(key ? { 'Idempotency-Key': key } : {}) }, data });
    }
    return { status: response.status(), data: response.status() === 204 ? null : await response.json() };
  }
  return { context, page, auth, json };
}
const planPath = '/businesses/me/gallery-plan/';
const subscription = s => `/dashboard/${s.auth.role}/subscription`;
const buyConfirm = page => page.getByRole('dialog').getByRole('button', { name: 'تأیید برداشت و خرید', exact: true });
const planResponse = page => page.waitForResponse(r => r.url().endsWith(planPath) && r.request().method() === 'POST');
async function purchase(s, kind = 'plan', expected = 201) {
  await s.page.getByRole('button', { name: kind === 'plan' ? /^خرید پلن ۳ماهه/ : /^خرید ۵ اعتبار اضافه/ }).click();
  const waiting = planResponse(s.page); await buyConfirm(s.page).click();
  const response = await waiting;
  assert.equal(response.status(), expected, JSON.stringify(await response.json()));
  if (expected === 201) await s.page.getByRole('dialog').waitFor({ state: 'hidden' });
  return response.json();
}
async function pick(page, placeholder, value) {
  await page.getByRole('combobox').filter({ hasText: new RegExp('^'+placeholder+'$') }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}
async function createThroughUI(s, label) {
  const p = s.page; activePage = p;
  await p.goto(base+'/sell', { waitUntil: 'domcontentloaded' });
  await pick(p, 'انتخاب برند', 'برند آزمون پلن');
  await p.getByPlaceholder('مثلا: کلاس E').fill(label);
  await pick(p, 'انتخاب سال', '۲۰۲۴'); await pick(p, 'انتخاب نوع پلاک', 'پلاک ملی');
  await p.getByPlaceholder('مثلا: هرمزگان').fill('تهران'); await p.getByPlaceholder('مثلا: بندرعباس').fill('تهران');
  await pick(p, 'انتخاب رنگ', 'سفید'); await pick(p, 'انتخاب نوع بدنه', 'سدان');
  await p.getByRole('button', { name: 'مرحله بعد', exact: true }).click();
  await pick(p, 'انتخاب گیربکس', 'اتوماتیک'); await pick(p, 'انتخاب سوخت', 'بنزینی'); await pick(p, 'انتخاب سیستم', 'جلو');
  await p.getByRole('button', { name: 'مرحله بعد', exact: true }).click();
  await p.getByPlaceholder('مثلا: ۱۵۰۰۰').fill('12000');
  await pick(p, 'انتخاب وضعیت', 'کارکرده تمیز'); await pick(p, 'انتخاب وضعیت بدنه', 'بدون رنگ');
  await pick(p, 'انتخاب وضعیت شاسی', 'سالم و پلمپ'); await pick(p, 'انتخاب وضعیت موتور', 'سالم');
  await pick(p, 'انتخاب وضعیت سند', 'سند به نام فروشنده');
  await p.locator('main textarea').fill('آگهی آزمون مسیر واقعی پلن');
  await p.getByRole('button', { name: 'مرحله بعد', exact: true }).click();
  await p.getByPlaceholder('مثلا: ۱۲,۵۰۰,۰۰۰,۰۰۰').fill('4000000000');
  await p.getByPlaceholder('مثلا: ۰۹۱۲۱۲۳۴۵۶۷').fill('09121111111');
  await p.locator('input[type=file][multiple]').setInputFiles(Array.from({ length: 5 }, (_, i) => ({ name: `plan-${i}.webp`, mimeType: 'image/webp', buffer: image })));
  await p.waitForFunction(() => !document.querySelector('main')?.textContent.includes('در حال فشرده‌سازی تصاویر'));
  const waiting = p.waitForResponse(r => r.url().endsWith('/catalog/listings/') && r.request().method() === 'POST');
  await p.locator('main').getByRole('button', { name: 'ثبت آگهی', exact: true }).click();
  const response = await waiting; const body = await response.json();
  assert.equal(response.status(), 201, JSON.stringify(body));
  await p.getByRole('heading', { name: 'آگهی شما با موفقیت ثبت شد', exact: true }).waitFor();
  return body;
}
async function createViaAPI(s, index) {
  const form = new FormData();
  const fields = { brand_name: 'برند آزمون پلن', model_name: `آزمون ${s.auth.role} ${index}`, production_year: 2024,
    plate_type: 'national', province: 'تهران', city: 'تهران', color: 'سفید', body_type: 'سدان',
    transmission: 'automatic', fuel_type: 'gasoline', drivetrain: 'fwd', mileage: 12000,
    condition: 'clean_used', body_condition: 'no_paint', chassis_condition: 'sealed', engine_condition: 'healthy',
    ownership_status: 'owner', price_type: 'fixed', price: 4000000000, contact_number: '09121111111', contact_preference: 'both' };
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  for (let i = 0; i < 5; i++) form.append('images', new Blob([image], { type: 'image/webp' }), `plan-${i}.webp`);
  const r = await s.context.request.post(api+'/catalog/listings/', { headers: { Authorization: `Bearer ${s.auth.access}` }, multipart: form });
  return { status: r.status(), data: await r.json() };
}
async function actionUI(s, row, action, expected = 200) {
  await row.getByRole('button', { name: action === 'pin' ? 'پین ۲۴ساعته' : /^(بوست آگهی|پیشنهاد بوست)/ }).click();
  const waiting = s.page.waitForResponse(r => r.url().endsWith(`/${action}/`) && r.request().method() === 'POST');
  await row.getByRole('button', { name: action === 'pin' ? 'تأیید مصرف ۱ پین' : 'تأیید مصرف ۱ بوست', exact: true }).click();
  const r = await waiting; assert.equal(r.status(), expected, JSON.stringify(await r.json()));
  if (expected === 200) await row.getByRole('button', { name: action === 'pin' ? 'تأیید مصرف ۱ پین' : 'تأیید مصرف ۱ بوست', exact: true }).waitFor({ state: 'hidden' });
}
try {
  const admin = await session('admin');
  for (const [tier, price, limit, boosts] of [['standard', 8_000_000, 18, 3], ['pro', 12_000_000, 25, 6], ['agency', 15_000_000, 38, 15]]) {
    const s = await session(tier); const p = s.page;
    await step(`${tier}: wallet purchase, refresh and no unconfirmed replacement`, async () => {
      await p.goto(base+subscription(s), { waitUntil: 'domcontentloaded' });
      if (tier === 'pro') await p.locator('label').filter({ hasText: 'انتخاب پلن' }).locator('select').selectOption('pro');
      const state = await purchase(s); assert.equal(state.remaining, limit); assert.equal(state.boosts_remaining, boosts);
      assert.equal(Number((await s.json('/operations/wallet/')).data.available), 20_000_000-price);
      const denied = await s.json(planPath, 'POST', { kind: 'plan', tier: tier === 'pro' ? 'standard' : tier }, crypto.randomUUID());
      assert.equal(denied.status, 409); assert.equal(Number((await s.json('/operations/wallet/')).data.available), 20_000_000-price);
      await p.reload({ waitUntil: 'domcontentloaded' }); await p.getByText(/انتخاب سطح بالاتر یا مدت طولانی‌تر، با پرداخت کامل/).waitFor();
      assert.equal(await p.getByRole('button', { name: /^خرید پلن ۳ماهه/ }).count(), 0);
    });
    const priorListings = (await s.json('/catalog/listings/?mine=true&page_size=100')).data.results;
    const ids = Array.from({ length: limit }, (_, index) => priorListings.find(item => item.model_name === (index === limit-1 ? `آخرین سهمیه ${tier}` : `آزمون ${s.auth.role} ${index}`))?.id);
    await step(`${tier}: real quota exhaustion and final slot through form`, async () => {
      for (let i = 0; i < limit-1; i++) { const item = await createViaAPI(s, i); assert.equal(item.status, 201, JSON.stringify(item.data)); ids[i] = item.data.id; }
      assert.equal((await s.json(planPath)).data.remaining, 1);
      const final = await createThroughUI(s, `آخرین سهمیه ${tier}`); ids[limit-1] = final.id;
      assert.equal((await s.json(planPath)).data.remaining, 0);
      assert.equal((await createViaAPI(s, 'denied')).status, 403);
      await p.goto(base+'/sell', { waitUntil: 'domcontentloaded' });
      await p.getByRole('button', { name: 'مشاهده اشتراک و خرید اعتبار اضافه', exact: true }).click();
      await p.waitForURL('**/subscription'); await p.getByRole('button', { name: /^خرید ۵ اعتبار اضافه/ }).waitFor();
    });
    await step(`${tier}: extra credits and publication consumes quota`, async () => {
      const extra = await purchase(s, 'bundle'); assert.equal(extra.remaining, 5);
      assert.equal(Number((await s.json('/operations/wallet/')).data.available), 17_000_000-price);
      const rejected = await admin.json(`/catalog/listings/${ids[0]}/reject/`, 'POST', { reason: 'رد آزمایشی برای بررسی آزادسازی سهمیه' });
      assert.equal(rejected.status, 200); assert.equal((await s.json(planPath)).data.remaining, 6);
      for (const id of ids.slice(1, tier === 'agency' ? 13 : 3)) assert.equal((await admin.json(`/catalog/listings/${id}/approve/`, 'POST', {})).status, 200);
      assert.equal((await s.json(planPath)).data.remaining, 6);
    });
    await step(`${tier}: boost confirmation, ordering, limit and unchanged expiry`, async () => {
      const id = ids[2], before = (await s.json(`/catalog/listings/${id}/`)).data;
      await p.goto(base+`/dashboard/${s.auth.role}`, { waitUntil: 'domcontentloaded' });
      const row = p.locator('tbody tr').filter({ has: p.locator(`button[aria-label="ویرایش آگهی برند آزمون پلن آزمون ${s.auth.role} 2"]`) });
      await p.locator('button[aria-label^="ویرایش آگهی"]').first().waitFor();
      if (!await row.count()) await p.getByRole('button', { name: 'صفحه بعد', exact: true }).click();
      await row.waitFor();
      for (let i = 0; i < boosts; i++) await actionUI(s, row, 'boost');
      await actionUI(s, row, 'boost', 403);
      const after = (await s.json(`/catalog/listings/${id}/`)).data;
      assert.equal(after.expires_at, before.expires_at); assert.equal(after.published_at, before.published_at);
      assert.equal((await s.json(planPath)).data.boosts_remaining, 0);
      const feed = await s.json('/catalog/listings/?summary=true&ordering=newest'); assert.equal(feed.data.results[0].id, id);
    });
    if (tier === 'agency') await step('agency: ten 24h pins, duplicate and limit', async () => {
      // Locate each approved row on the paginated business list.
      for (let index = 2; index < 12; index++) {
        const row = p.locator('tbody tr').filter({ has: p.locator(`button[aria-label="ویرایش آگهی برند آزمون پلن آزمون agency ${index}"]`) });
        if (!await row.count()) {
          await p.getByRole('button', { name: 'صفحه بعد', exact: true }).click(); await row.waitFor();
        }
        await actionUI(s, row, 'pin');
        const item = (await s.json(`/catalog/listings/${ids[index]}/`)).data;
        assert.ok(Date.parse(item.pinned_until) > Date.now()+23*3600_000);
      }
      assert.equal((await s.json(planPath)).data.pins_remaining, 0);
      const duplicate = await s.json(`/businesses/me/listings/${ids[2]}/pin/`, 'POST', { confirmed: true }, crypto.randomUUID());
      assert.ok([403, 409].includes(duplicate.status));
      const denied = await s.json(`/businesses/me/listings/${ids[12]}/pin/`, 'POST', { confirmed: true }, crypto.randomUUID());
      assert.equal(denied.status, 403);
    });
    await step(`${tier}: mobile subscription layout`, async () => {
      await p.setViewportSize({ width: 390, height: 844 }); await p.goto(base+subscription(s), { waitUntil: 'domcontentloaded' });
      await p.getByRole('button', { name: /^خرید ۵ اعتبار اضافه/ }).waitFor();
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
      await p.screenshot({ path: `artifacts/browser-audit/plans-${tier}-mobile.png` });
    });
    await s.context.close();
  }
  const low = await session('low');
  await step('insufficient funds: no debit, sandbox cancel/success, retry purchase', async () => {
    const p = low.page; await p.goto(base+subscription(low), { waitUntil: 'domcontentloaded' });
    const failed = await purchase(low, 'plan', 402); assert.equal(failed.required_topup, '3000000');
    assert.equal(Number((await low.json('/operations/wallet/')).data.available), 5_000_000);
    assert.equal((await low.json(planPath)).data.active, false);
    await p.getByRole('button', { name: 'شارژ کسری یا مبلغ دلخواه', exact: true }).click();
    await p.getByRole('heading', { name: 'کیف پول', exact: true }).waitFor();
    assert.equal(await p.getByLabel('مبلغ به تومان').inputValue(), '3000000');
    await p.getByRole('button', { name: 'شروع شارژ آزمایشی', exact: true }).click();
    await p.getByRole('button', { name: 'لغو پرداخت آزمایشی', exact: true }).click();
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(Number((await low.json('/operations/wallet/')).data.available), 5_000_000);
    await p.getByRole('button', { name: 'شروع شارژ آزمایشی', exact: true }).click();
    await p.getByRole('button', { name: 'شبیه‌سازی پرداخت موفق', exact: true }).click();
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(Number((await low.json('/operations/wallet/')).data.available), 8_000_000);
    await p.getByRole('button', { name: 'بازگشت به خرید اشتراک', exact: true }).click();
    await purchase(low); assert.equal(Number((await low.json('/operations/wallet/')).data.available), 0);
  });
  await low.context.close();
  const upgrade = await session('upgrade');
  await step('upgrade: full new price, restart period, six and twelve months, replay safety', async () => {
    const p = upgrade.page;
    await p.goto(base+subscription(upgrade), { waitUntil: 'domcontentloaded' });
    const original = await purchase(upgrade);
    await p.locator('label').filter({ hasText: 'انتخاب پلن' }).locator('select').selectOption('pro');
    await p.getByRole('button', { name: 'جایگزینی با پلن بالاتر', exact: true }).click();
    await p.getByRole('dialog').getByText(/قیمت کامل دریافت می‌شود، نه مابه‌التفاوت/).waitFor();
    const waiting = planResponse(p); await buyConfirm(p).click();
    const result = await waiting; assert.equal(result.status(), 201);
    const upgraded = await result.json(); assert.notEqual(upgraded.plan_id, original.plan_id);
    assert.equal(Number((await upgrade.json('/operations/wallet/')).data.available), 80_000_000);
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
    for (const [term, amount] of [[6, 21_000_000], [12, 45_000_000]]) {
      const before = Number((await upgrade.json('/operations/wallet/')).data.available);
      await p.locator('label').filter({ hasText: 'مدت اشتراک' }).locator('select').selectOption(String(term));
      await p.getByRole('button', { name: 'جایگزینی با پلن بالاتر', exact: true }).click();
      const response = planResponse(p); await buyConfirm(p).click();
      const r = await response; assert.equal(r.status(), 201);
      const state = await r.json(); assert.equal(state.term_months, term);
      assert.equal(Date.parse(state.ends_at)-Date.parse(state.starts_at), term*30*86400_000);
      await p.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(Number((await upgrade.json('/operations/wallet/')).data.available), before-amount);
    }
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.getByText('پلن فعال: حرفه‌ای · ۱۲ ماهه', { exact: true }).waitFor();
    assert.equal(await p.getByRole('button', { name: 'جایگزینی با پلن بالاتر', exact: true }).count(), 0);
    await p.setViewportSize({ width: 390, height: 844 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await p.screenshot({ path: 'artifacts/browser-audit/plans-upgrade-mobile.png' });
  });
  await upgrade.context.close();
  const free = await session('free');
  await step('free plan: activation, one real form submission, no second listing or boost', async () => {
    const p = free.page; await p.goto(base+'/pricing', { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: '۱۲ ماهه', exact: true }).click();
    await p.getByText('۲۹,۰۰۰,۰۰۰ تومان', { exact: true }).waitFor();
    await p.getByText('۴۵,۰۰۰,۰۰۰ تومان', { exact: true }).waitFor();
    await p.getByRole('button', { name: '۶ ماهه', exact: true }).click();
    await p.getByText('۱۵,۰۰۰,۰۰۰ تومان', { exact: true }).waitFor();
    await p.getByRole('button', { name: 'فعال‌سازی رایگان یک‌ماهه', exact: true }).click();
    await p.waitForURL('**/sell');
    const item = await createThroughUI(free, 'آگهی پلن رایگان');
    assert.equal((await free.json('/catalog/listing-plan/')).data.remaining, 0);
    assert.equal((await createViaAPI(free, 'denied')).status, 403);
    assert.equal((await free.json(`/businesses/me/listings/${item.id}/boost/`, 'POST', { confirmed: true }, crypto.randomUUID())).status, 403);
    await p.goto(base+'/sell', { waitUntil: 'domcontentloaded' });
    await p.getByText('سهمیه یک آگهی این دوره مصرف یا رزرو شده است.', { exact: true }).waitFor();
    assert.equal(Number((await free.json('/operations/wallet/')).data.available), 20_000_000);
  });
  await free.context.close(); await admin.context.close();
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/plans-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
