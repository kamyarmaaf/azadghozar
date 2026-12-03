// UI and multipart-contract checks with synthetic API responses only.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const user = { id: 777773, username: 'synthetic-cover-ui', display_name: 'کاربر آزمون کاور', role: 'seller', first_name: 'کاربر', last_name: 'آزمون', phone_number: '+989120000999', profile_completed_at: new Date().toISOString(), business_access: null };
let listing = {
  id: user.id, owner: user.id, status: 'active', publication_expired: false, expires_at: '2099-01-01T00:00:00Z', auction_edit_locked: false,
  brand_name: 'Toyota', model_name: 'Camry', trim_name: '', production_year: 2024, plate_type: 'national', free_zone: '', province: 'تهران', city: 'تهران', color: 'سفید', body_type: 'سدان',
  engine_description: '', transmission: 'automatic', fuel_type: 'gasoline', drivetrain: 'front', mileage: 1000, condition: 'used', condition_label: 'سالم', body_condition: 'no_paint', body_condition_label: 'بدون رنگ', chassis_condition: 'sealed', engine_condition: 'healthy', insurance_months: 3, ownership_status: 'owner',
  description: '', price: 1000000000, price_type: 'fixed', trade_possible: false, contact_number: '+989120000999', contact_preference: 'both', video: null, video2: null,
  image_files: Array.from({ length: 5 }, (_, index) => ({ id: index + 1, file: `/synthetic-cover-${index + 1}.webp`, sort_order: index, file_size: 100 })),
};
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
const writes = [], results = [], errors = [];
await context.route('**/api/v1/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname;
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  let data = { results: [], count: 0, unread_count: 0, next: null, previous: null };
  if (path.endsWith('/auth/me/')) data = user;
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/catalog/listing-plan/')) data = { active: true, remaining: 1, ends_at: '2099-01-01T00:00:00Z' };
  if (path.endsWith('/catalog/listings/777773/')) {
    if (request.method() === 'PATCH') {
      const form = await new Response(request.postDataBuffer(), { headers: { 'content-type': request.headers()['content-type'] } }).formData();
      const retained = form.getAll('retained_image_ids').map(Number), files = form.getAll('images');
      const coverIndex = form.has('cover_upload_index') ? Number(form.get('cover_upload_index')) : null;
      const added = files.map((file, index) => ({ id: 100 + index, file: `/synthetic-cover-${file.name}`, sort_order: 0, file_size: file.size }));
      let photos = [...retained.map(id => listing.image_files.find(image => image.id === id)), ...added];
      if (coverIndex !== null) photos = [added[coverIndex], ...photos.filter(image => image !== added[coverIndex])];
      listing = { ...listing, status: 'pending', image_files: photos.map((image, index) => ({ ...image, sort_order: index })) };
      writes.push({ retained, coverIndex, files: files.map(file => file.name), chosenId: listing.image_files[0].id });
    }
    data = listing;
  }
  return route.fulfill({ status: 200, json: data, headers: cors });
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access');
  localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'seller', dashboardPage: 'seller-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
const page = await context.newPage();
page.setDefaultTimeout(45000);
page.on('pageerror', error => errors.push(error.message));
await mkdir('artifacts/browser-audit', { recursive: true });
const old = page.locator('[data-listing-image-kind="existing"]'), fresh = page.locator('[data-listing-image-kind="new"]');
const images = page.locator('input[type="file"][accept="image/jpeg,image/png,image/webp"]');
async function finalStep() { for (let index = 0; index < 3; index++) await page.getByRole('button', { name: 'مرحله بعد', exact: true }).click(); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
try {
  await page.goto(`${base}/cars/777773/edit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByRole('heading', { name: 'ویرایش آگهی خودرو', exact: true }).waitFor(); await finalStep();
  const pngs = await page.evaluate(() => ['red', 'blue'].map(color => {
    const canvas = document.createElement('canvas'); canvas.width = 80; canvas.height = 60;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, 80, 60);
    return canvas.toDataURL('image/png').split(',')[1];
  }));
  const files = pngs.map((base64, index) => ({ name: `synthetic-${index}.png`, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') }));
  await images.setInputFiles(files); await fresh.nth(1).waitFor();
  await step('a fresh cover can replace the old cover and switch back without deleting photos', async () => {
    await fresh.nth(1).getByRole('button', { name: /به‌عنوان تصویر اصلی/ }).click();
    assert.equal(await old.getByText('تصویر اصلی', { exact: true }).count(), 0);
    assert.equal(await fresh.getByText('تصویر اصلی', { exact: true }).count(), 1);
    await old.first().getByRole('button', { name: /به‌عنوان تصویر اصلی/ }).click();
    assert.equal(await fresh.getByText('تصویر اصلی', { exact: true }).count(), 0);
    assert.equal(await old.getByText('تصویر اصلی', { exact: true }).count(), 1);
    assert.equal(await old.count(), 5);
  });
  await step('the selected upload stays selected after reordering and removal falls back safely', async () => {
    const selected = await fresh.nth(1).getAttribute('data-listing-image-id');
    await fresh.nth(1).getByRole('button', { name: /به‌عنوان تصویر اصلی/ }).click();
    await fresh.nth(1).getByRole('button', { name: 'قبلی', exact: true }).click();
    assert.equal(await fresh.first().getAttribute('data-listing-image-id'), selected);
    await fresh.first().getByText('تصویر اصلی', { exact: true }).waitFor();
    await fresh.first().getByRole('button', { name: 'حذف تصویر جدید', exact: true }).click();
    assert.equal(await fresh.count(), 1); assert.equal(await old.getByText('تصویر اصلی', { exact: true }).count(), 1);
    await images.setInputFiles(files[1]); await fresh.nth(1).waitFor();
    await fresh.nth(1).getByRole('button', { name: /به‌عنوان تصویر اصلی/ }).click();
    await fresh.nth(1).getByRole('button', { name: 'قبلی', exact: true }).click();
  });
  await step('mobile cover controls fit and save the chosen first upload with all old photos retained', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
    await page.getByText('تغییرات آگهی ذخیره شد', { exact: true }).waitFor();
    assert.equal(writes.length, 1); assert.equal(writes[0].coverIndex, 0);
    assert.deepEqual(writes[0].retained, [1, 2, 3, 4, 5]); assert.equal(writes[0].files.length, 2);
  });
  await step('reopening shows the saved new cover and supports selecting an old image again', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'ویرایش آگهی خودرو', exact: true }).waitFor(); await finalStep();
    assert.equal(Number(await old.first().getAttribute('data-listing-image-id')), writes[0].chosenId);
    await old.first().getByText('تصویر اصلی', { exact: true }).waitFor();
    await page.locator('[data-listing-image-kind="existing"][data-listing-image-id="1"]').getByRole('button', { name: /به‌عنوان تصویر اصلی/ }).click();
    await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
    await page.getByText('تغییرات آگهی ذخیره شد', { exact: true }).waitFor();
    assert.equal(writes[1].coverIndex, null); assert.equal(writes[1].retained[0], 1); assert.equal(writes[1].retained.length, 7);
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/uploaded-cover-failure.png', fullPage: true }).catch(() => {});
  console.error(`Page errors: ${JSON.stringify(errors)}`); throw error;
} finally {
  await writeFile('artifacts/browser-audit/uploaded-cover-results.json', JSON.stringify({ api: 'synthetic', results, writes, errors }, null, 2));
  await browser.close();
}
