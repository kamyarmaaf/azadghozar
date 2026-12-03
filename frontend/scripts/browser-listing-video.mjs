// Local UI regression checks. Every API request is synthetic; no ad is saved.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const validVideo = process.env.BROWSER_VALID_VIDEO;
assert(validVideo, 'Set BROWSER_VALID_VIDEO to an existing local, playable MP4/WebM/MOV fixture.');
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const errors = [], results = [];
const now = new Date().toISOString();
const user = { id: 777772, username: 'synthetic-video-ui', display_name: 'کاربر آزمون ویدیو', role: 'seller', first_name: 'کاربر', last_name: 'آزمون', phone_number: '+989120000999', profile_completed_at: now, business_access: null };
const listing = {
  id: user.id, owner: user.id, status: 'active', publication_expired: false, expires_at: '2099-01-01T00:00:00Z', auction_edit_locked: false,
  brand_name: 'Toyota', model_name: 'Camry', trim_name: '', production_year: 2024, plate_type: 'national', free_zone: '', province: 'تهران', city: 'تهران', color: 'سفید', body_type: 'سدان',
  engine_description: '', transmission: 'automatic', fuel_type: 'gasoline', drivetrain: 'front', mileage: 1000, condition: 'used', condition_label: 'سالم', body_condition: 'no_paint', body_condition_label: 'بدون رنگ', chassis_condition: 'sealed', engine_condition: 'healthy', insurance_months: 3, ownership_status: 'owner',
  description: '', price: 1000000000, price_type: 'fixed', trade_possible: false, contact_number: '+989120000999', contact_preference: 'both', video: null, video2: null,
  image_files: Array.from({ length: 5 }, (_, index) => ({ id: index + 1, file: '/synthetic-video-test.webp', sort_order: index })),
};
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
await context.route('**/api/v1/**', route => {
  const request = route.request(), path = new URL(request.url()).pathname;
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  let data = { results: [], count: 0, unread_count: 0, next: null, previous: null };
  if (path.endsWith('/auth/me/')) data = user;
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/catalog/listing-plan/')) data = { active: true, professional: true, remaining: 1, limit: 1, used: 0, ends_at: '2099-01-01T00:00:00Z' };
  if (path.endsWith('/catalog/listings/777772/')) data = listing;
  return route.fulfill({ status: 200, json: data, headers: cors });
});
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-ui-access');
  localStorage.setItem('azadgozar-refresh-token', 'synthetic-ui-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'seller', dashboardPage: 'seller-dashboard', profileCompleted: true }, isAuthenticated: true } }));
  const active = new Set();
  const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = file => { const url = create(file); active.add(url); return url; };
  URL.revokeObjectURL = url => { active.delete(url); revoke(url); };
  window.__videoTestUrls = active;
  window.__stallVideoProbe = false;
  const descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  const load = HTMLMediaElement.prototype.load;
  Object.defineProperty(HTMLMediaElement.prototype, 'src', { ...descriptor, set(value) {
    if (window.__stallVideoProbe && this.tagName === 'VIDEO' && !this.isConnected) return;
    descriptor.set.call(this, value);
  } });
  HTMLMediaElement.prototype.load = function () {
    if (window.__stallVideoProbe && this.tagName === 'VIDEO' && !this.isConnected) return;
    return load.call(this);
  };
}, user);
const page = await context.newPage();
page.setDefaultTimeout(45000);
page.on('pageerror', error => errors.push(error.message));
await mkdir('artifacts/browser-audit', { recursive: true });
const badFile = { name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('synthetic corrupt video bytes') };
const primary = page.locator('#listing-video'), secondary = page.locator('#professional-video-two');
const save = page.getByRole('button', { name: 'ذخیره تغییرات', exact: true });
async function urls(count) { await page.waitForFunction(count => window.__videoTestUrls.size === count, count); }
async function stall(value) { await page.evaluate(value => { window.__stallVideoProbe = value; }, value); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
try {
  await page.goto(`${base}/cars/777772/edit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByRole('heading', { name: 'ویرایش آگهی خودرو', exact: true }).waitFor();
  for (let index = 0; index < 3; index++) await page.getByRole('button', { name: 'مرحله بعد', exact: true }).click();
  await save.waitFor();
  assert(await save.isEnabled());
  await step('native corrupt media fails and the same file can be selected again', async () => {
    for (let index = 0; index < 2; index++) {
      await primary.setInputFiles(badFile);
      await page.locator('#listing-video-error').filter({ hasText: 'ویدیو خراب است' }).waitFor();
      await urls(0); assert(await save.isEnabled());
    }
    await primary.setInputFiles(validVideo);
    await page.getByRole('button', { name: 'حذف ویدیو', exact: true }).waitFor();
    await urls(1); assert(await save.isEnabled());
    await page.getByRole('button', { name: 'حذف ویدیو', exact: true }).click(); await urls(0);
  });
  await step('missing browser events reach the real 20-second deadline and release the form', async () => {
    await stall(true); await primary.setInputFiles(badFile);
    await page.getByText('در حال پردازش ویدیو...', { exact: true }).waitFor(); assert(await save.isDisabled());
    await page.locator('#listing-video-error').filter({ hasText: 'بیش از حد طول کشید' }).waitFor();
    await urls(0); assert(await save.isEnabled());
  });
  await step('both pending videos block save and cancelling each releases its own request', async () => {
    await primary.setInputFiles(badFile); await secondary.setInputFiles(badFile); await urls(2);
    await page.getByRole('button', { name: 'لغو بررسی ویدیو', exact: true }).click(); await urls(1); assert(await save.isDisabled());
    await page.getByRole('button', { name: 'لغو بررسی ویدیوی دوم', exact: true }).click(); await urls(0); assert(await save.isEnabled());
  });
  await step('latest secondary file wins and invalid replacements preserve the valid selection', async () => {
    await secondary.setInputFiles(badFile); await urls(1); await stall(false);
    await secondary.setInputFiles(validVideo); await urls(0);
    await page.getByRole('button', { name: 'حذف ویدیوی دوم', exact: true }).waitFor();
    const selected = await secondary.locator('..').innerText();
    await secondary.setInputFiles(badFile); await page.locator('#second-video-error').waitFor(); await urls(0);
    assert((await secondary.locator('..').innerText()).includes(selected.split('\n').find(text => text.endsWith('.mp4'))));
    assert(await save.isEnabled());
  });
  await step('mobile corruption recovery leaves no overflow or processing lock', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await primary.setInputFiles(badFile); await page.locator('#listing-video-error').waitFor(); await urls(0);
    assert(await save.isEnabled());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/listing-video-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/listing-video-failure.png', fullPage: true }).catch(() => {});
  console.error(`Page errors: ${JSON.stringify(errors)}`);
  throw error;
} finally {
  await writeFile('artifacts/browser-audit/listing-video-results.json', JSON.stringify({ api: 'synthetic', results, errors }, null, 2));
  await browser.close();
}
