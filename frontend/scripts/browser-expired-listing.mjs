// UI checks use synthetic API responses; real backend behavior is covered by
// tests/api/test_expired_listing_edit.py against isolated PostgreSQL.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const base = 'http://localhost:3002';
const modulePath = process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const { chromium } = await import(pathToFileURL(modulePath).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const errors = [], results = [];
const now = new Date().toISOString();
const user = { id: 777771, username: 'synthetic-expiry-ui', display_name: 'کاربر آزمون انقضا', role: 'seller', first_name: 'کاربر', last_name: 'آزمون', phone_number: '', profile_completed_at: now, business_access: null };
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
// All API calls are intercepted so this smoke check cannot mutate real data.
await context.route('**/api/v1/**', async route => {
  const request = route.request();
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const path = new URL(request.url()).pathname;
  let data = { results: [], count: 0, unread_count: 0, next: null, previous: null };
  if (path.endsWith('/auth/me/')) data = user;
  if (path.endsWith('/operations/public/')) data = { settings: { site_name: 'آزمون محلی', support_phone: '', support_email: '', announcement: '', newsletter_enabled: false }, banners: [], stats: { active_listings: 0, verified_businesses: 0 } };
  if (path.endsWith('/catalog/listing-plan/')) data = { active: true, remaining: 1, limit: 1, used: 0, ends_at: '2099-01-01T00:00:00Z' };
  if (path.endsWith('/catalog/listings/777771/')) data = { id: 777771, owner: user.id, status: 'active', publication_expired: true, expires_at: '2020-01-01T00:00:00Z', auction_edit_locked: false };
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
try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`${base}/cars/777771/edit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const button = page.getByRole('button', { name: 'ثبت آگهی جدید', exact: true });
    await button.waitFor();
    await page.getByRole('alert').filter({ hasText: 'مهلت نمایش این آگهی تمام شده است' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'ویرایش آگهی خودرو', exact: true }).count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: `artifacts/browser-audit/expired-listing-${viewport.width}.png` });
    await button.click();
    await page.waitForURL(`${base}/sell`);
    await page.getByRole('heading', { name: 'ثبت آگهی خودرو', exact: true }).waitFor();
    results.push({ viewport: viewport.width, passed: true, checks: ['expired edit blocked', 'new submission opens', 'no horizontal overflow'] });
    console.log(`PASS ${viewport.width}px: expired edit blocked and new submission opens.`);
  }
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: 'artifacts/browser-audit/expired-listing-failure.png', fullPage: true }).catch(() => {});
  console.error(`Browser check failed at ${page.url()}; page errors: ${JSON.stringify(errors)}`);
  throw error;
} finally {
  await writeFile('artifacts/browser-audit/expired-listing-results.json', JSON.stringify({ api: 'synthetic', results, errors }, null, 2));
  await browser.close();
}
