import { pathToFileURL } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1';
const out = 'artifacts/listing-lifecycle';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [], errors = [], stamp = Date.now();
const model = 'Lifecycle Camry ' + stamp;
let current, listingId, original, seller, admin, buyer, removed = false;
async function report() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, listingId, model }, null, 2)); }
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); if (current) { await current.page.screenshot({ path: out + '/failure.png', fullPage: true }); console.log((await current.page.locator('main').first().innerText()).slice(-2800)); } throw error; }
  finally { await report(); }
}
async function login(role, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(60000);
  page.on('pageerror', error => errors.push({ role, message: error.message }));
  const check = await context.request.get(api + '/operations/public/'); assert.equal(check.status(), 200);
  const configuration = page.waitForResponse(r => r.url().includes('/operations/public/'));
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
  // Verify the compiled frontend's API before writing fixture credentials.
  assert.equal(new URL((await configuration).url()).origin, 'http://localhost:8001');
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-' + role);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
  const response = await pending; assert.equal(new URL(response.url()).origin, 'http://localhost:8001'); assert.equal(response.status(), 200);
  const token = (await response.json()).access;
  await page.waitForURL('**/dashboard/' + role);
  return { page, context, headers: { Authorization: 'Bearer ' + token } };
}
async function pick(page, placeholder, value) {
  await page.getByRole('combobox').filter({ hasText: new RegExp('^' + placeholder + '$') }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}
async function next(page) { await page.getByRole('button', { name: 'مرحله بعد', exact: true }).click(); }
async function ownerDetail() { const r = await seller.context.request.get(`${api}/catalog/listings/${listingId}/`, { headers: seller.headers }); assert.equal(r.status(), 200); return r.json(); }
async function publicMissing() {
  const r = await buyer.context.request.get(`${api}/catalog/listings/${listingId}/`); assert.equal(r.status(), 404);
  const search = await buyer.context.request.get(`${api}/catalog/listings/?q=${encodeURIComponent(model)}&summary=true`); assert.equal((await search.json()).count, 0);
}
async function approve() {
  current = admin; const page = admin.page;
  await page.goto(base + '/dashboard/admin/listings', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: new RegExp('انتخاب نوع تأیید.*' + model) }).click();
  const pending = page.waitForResponse(r => r.url().endsWith(`/listings/${listingId}/approve/`));
  await page.getByRole('menuitem', { name: 'آگهی عادی', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 200, await response.text());
  assert.equal((await response.json()).status, 'active');
}
async function openEdit() {
  current = seller; const page = seller.page;
  await page.goto(base + '/dashboard/seller/listings', { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'جستجو در آگهی‌های من' }).fill(model);
  await page.getByRole('button', { name: new RegExp('ویرایش آگهی.*' + model) }).click();
  await page.getByPlaceholder('مثلا: کلاس E').waitFor();
  assert.equal(await page.getByPlaceholder('مثلا: کلاس E').inputValue(), model);
  return page;
}
async function saveEdit(page) {
  const pending = page.waitForResponse(r => r.url().endsWith(`/listings/${listingId}/`) && r.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  const response = await pending; assert.equal(response.status(), 200, await response.text());
  const data = await response.json(); assert.equal(data.status, 'pending');
  await page.getByRole('heading', { name: 'تغییرات آگهی ذخیره شد', exact: true }).waitFor();
  return data;
}
try {
  seller = await login('seller'); current = seller;
  await step('seller completes four steps, upload and retry without duplicate submission', async () => {
    const page = seller.page;
    await page.goto(base + '/sell', { waitUntil: 'domcontentloaded' });
    assert.equal(await page.getByRole('button', { name: 'مرحله بعد', exact: true }).isDisabled(), true);
    await pick(page, 'انتخاب برند', 'تویوتا آزمایشی'); await page.getByPlaceholder('مثلا: کلاس E').fill(model);
    await pick(page, 'انتخاب سال', '۲۰۲۴'); await pick(page, 'انتخاب نوع پلاک', 'پلاک ملی');
    await page.getByPlaceholder('مثلا: هرمزگان').fill('تهران'); await page.getByPlaceholder('مثلا: بندرعباس').fill('تهران');
    await pick(page, 'انتخاب رنگ', 'سفید'); await pick(page, 'انتخاب نوع بدنه', 'سدان'); await next(page);
    await pick(page, 'انتخاب گیربکس', 'اتوماتیک'); await pick(page, 'انتخاب سوخت', 'بنزینی'); await pick(page, 'انتخاب سیستم', 'جلو'); await next(page);
    await page.getByPlaceholder('مثلا: ۱۵۰۰۰').fill('12000');
    await pick(page, 'انتخاب وضعیت', 'کارکرده تمیز'); await pick(page, 'انتخاب وضعیت بدنه', 'بدون رنگ');
    await pick(page, 'انتخاب وضعیت شاسی', 'سالم و پلمپ'); await pick(page, 'انتخاب وضعیت موتور', 'سالم'); await pick(page, 'انتخاب وضعیت سند', 'سند به نام فروشنده');
    await page.locator('main textarea').fill('آگهی مختص آزمون چرخه ثبت و مدیریت ' + stamp); await next(page);
    await page.getByPlaceholder('مثلا: ۱۲,۵۰۰,۰۰۰,۰۰۰').fill('5200000000');
    const bytes = await readFile('public/images/body-types-premium.webp');
    await page.locator('input[type=file][multiple]').setInputFiles(Array.from({ length: 5 }, (_, i) => ({ name: `listing-${i}.webp`, mimeType: 'image/webp', buffer: bytes })));
    const submit = page.locator('main').getByRole('button', { name: 'ثبت آگهی', exact: true });
    await page.waitForFunction(() => !document.querySelector('main')?.textContent.includes('در حال فشرده‌سازی تصاویر'));
    const firstPreview = page.getByRole('img', { name: 'تصویر خودرو ۱', exact: true });
    const previousCover = await firstPreview.getAttribute('src');
    await page.getByRole('button', { name: 'بعدی', exact: true }).first().click();
    await page.waitForFunction(previous => document.querySelector('img[alt="تصویر خودرو ۱"]')?.getAttribute('src') !== previous, previousCover);
    await page.route('**/catalog/listings/', r => r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ذخیره آگهی' } }) : r.continue());
    await submit.click(); await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی ذخیره آگهی' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'حذف تصویر جدید', exact: true }).count(), 5);
    await page.unroute('**/catalog/listings/');
    let posts = 0; const listener = r => { if (r.url() === api + '/catalog/listings/' && r.method() === 'POST') posts++; }; page.on('request', listener);
    const pending = page.waitForResponse(r => r.url() === api + '/catalog/listings/' && r.request().method() === 'POST');
    await submit.evaluate(el => { el.click(); el.click(); });
    const response = await pending; assert.equal(response.status(), 201, await response.text()); original = await response.json(); listingId = original.id;
    await page.getByRole('heading', { name: 'آگهی شما با موفقیت ثبت شد', exact: true }).waitFor(); page.off('request', listener);
    assert.equal(posts, 1); assert.equal(original.status, 'pending'); assert.equal(original.image_files.length, 5);
  });
  buyer = await login('buyer', 390);
  await step('pending listing stays private and buyer cannot edit, delete or approve it', async () => {
    await publicMissing();
    for (const [suffix, method, data] of [['', 'patch', { price: 1 }], ['', 'delete', undefined], ['approve/', 'post', {}]]) {
      const response = await buyer.context.request[method](`${api}/catalog/listings/${listingId}/${suffix}`, { headers: buyer.headers, data });
      assert.ok([403, 404].includes(response.status()), 'Unexpected permission result: ' + response.status());
    }
    assert.equal((await ownerDetail()).price, 5200000000);
  });
  admin = await login('admin');
  await step('admin approves and buyer finds the published listing through real search', async () => {
    await approve(); current = buyer;
    await buyer.page.goto(base + '/cars?q=' + encodeURIComponent(model), { waitUntil: 'domcontentloaded' });
    await buyer.page.getByRole('heading', { name: new RegExp(model) }).waitFor();
    await buyer.page.getByRole('button', { name: 'جزئیات', exact: true }).click();
    await buyer.page.waitForURL('**/cars/' + listingId);
    await buyer.page.getByRole('heading', { name: new RegExp(model) }).waitFor();
    assert.equal(await buyer.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
    const data = await (await buyer.context.request.get(`${api}/catalog/listings/${listingId}/`)).json();
    assert.equal(data.status, 'active'); assert.equal(data.image_files.length, 5);
    for (const image of data.image_files) assert.equal((await buyer.context.request.get(image.file)).status(), 200);
  });
  await step('seller edits on mobile, reorders/replaces images and returns to moderation', async () => {
    await seller.page.setViewportSize({ width: 390, height: 844 });
    const page = await openEdit(); await next(page); await next(page);
    await page.locator('main textarea').fill('توضیحات اصلاح‌شده برای آزمون مدیریت آگهی'); await next(page);
    assert.equal(await page.getByRole('button', { name: 'حذف تصویر فعلی', exact: true }).count(), 5);
    await page.getByRole('button', { name: 'بعدی', exact: true }).first().click();
    await page.getByRole('button', { name: 'حذف تصویر فعلی', exact: true }).last().click();
    await page.locator('input[type=file][multiple]').setInputFiles('public/images/body-types-premium.webp');
    await page.getByPlaceholder('مثلا: ۱۲,۵۰۰,۰۰۰,۰۰۰').fill('5300000000');
    await page.waitForFunction(() => !document.querySelector('main')?.textContent.includes('در حال فشرده‌سازی تصاویر'));
    const data = await saveEdit(page);
    assert.equal(data.price, 5300000000); assert.equal(data.image_files.length, 5);
    assert.deepEqual(data.image_files.slice(0, 2).map(x => x.id), [original.image_files[1].id, original.image_files[0].id]);
    assert.ok(!data.image_files.some(x => x.id === original.image_files[4].id));
    await publicMissing();
  });
  const reason = 'لطفاً توضیحات خودرو را کامل‌تر وارد کنید.';
  await step('admin rejects with reason and seller sees that reason in their own panel', async () => {
    current = admin; const page = admin.page;
    await page.goto(base + '/dashboard/admin/listings', { waitUntil: 'domcontentloaded' });
    const action = page.getByRole('button', { name: new RegExp('انتخاب نوع تأیید.*' + model) });
    await action.locator('..').getByRole('button', { name: 'رد', exact: true }).click();
    await page.getByRole('textbox', { name: 'دلیل رد آگهی', exact: true }).fill(reason);
    const rejected = page.waitForResponse(r => r.url().endsWith(`/listings/${listingId}/reject/`));
    await page.getByRole('button', { name: 'ثبت دلیل و رد آگهی', exact: true }).click(); assert.equal((await rejected).status(), 200);
    const data = await ownerDetail(); assert.equal(data.status, 'rejected'); assert.equal(data.rejection_reason, reason);
    current = seller; await seller.page.goto(base + '/dashboard/seller/listings', { waitUntil: 'domcontentloaded' });
    await seller.page.getByRole('textbox', { name: 'جستجو در آگهی‌های من' }).fill(model);
    await seller.page.getByText('علت: ' + reason, { exact: true }).waitFor();
    await publicMissing();
  });
  await step('seller corrects a rejected listing, images persist and admin republishes', async () => {
    const page = await openEdit(); await next(page); await next(page);
    await page.locator('main textarea').fill('توضیحات کامل و اصلاح‌شده پس از رسیدگی مدیر'); await next(page);
    const data = await saveEdit(page); assert.equal(data.rejection_reason, ''); assert.equal(data.image_files.length, 5);
    await approve();
    const response = await buyer.context.request.get(`${api}/catalog/listings/?q=${encodeURIComponent(model)}&summary=true`);
    const found = await response.json(); assert.equal(found.count, 1); assert.equal(found.results[0].id, listingId);
  });
  await step('owner deletes via dashboard and listing disappears from public search and detail', async () => {
    current = seller; const page = seller.page;
    await page.goto(base + '/dashboard/seller/listings', { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'جستجو در آگهی‌های من' }).fill(model);
    page.once('dialog', dialog => dialog.accept());
    const pending = page.waitForResponse(r => r.url().endsWith(`/listings/${listingId}/`) && r.request().method() === 'DELETE');
    await page.getByRole('button', { name: new RegExp('حذف آگهی.*' + model) }).click(); assert.equal((await pending).status(), 204); removed = true;
    await publicMissing();
    assert.deepEqual(errors, []);
  });
} finally {
  if (listingId && seller && !removed) {
    const cleanup = await seller.context.request.delete(`${api}/catalog/listings/${listingId}/`, { headers: seller.headers });
    results.push({ name: 'remove isolated listing fixture', passed: [204, 404].includes(cleanup.status()) });
  }
  await report(); await browser.close();
}
