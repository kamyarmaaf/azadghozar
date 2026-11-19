import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1', out = 'artifacts/access-boundaries';
await mkdir(out, { recursive: true });
const run = String(Date.now()), results = [], errors = [];
let fixture, browser, context, page, secondary, release, held = false;
function control(action) {
  return JSON.parse(execFileSync('docker', ['exec', '-e', 'ACCESS_JOURNEY_RUN=' + run, '-e', 'ACCESS_JOURNEY_ACTION=' + action,
    'karvo-test-backend-1', 'python', 'manage.py', 'shell', '-c', "exec(open('tests/browser_access_fixture.py',encoding='utf-8').read())"], { encoding: 'utf8', timeout: 45000 }).trim().split(/\r?\n/).at(-1));
}
async function save() { await writeFile(out + '/results.json', JSON.stringify({ results, errors, run }, null, 2)); }
async function step(name, fn) {
  try { await fn(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); await (secondary || page).screenshot({ path: out + '/failure.png', fullPage: true }); throw error; }
  finally { await save(); }
}
async function login(role) {
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('شماره موبایل یا نام کاربری').fill(fixture[role].username);
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  const pending = page.waitForResponse(r => r.url().endsWith('/auth/login/password/'));
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click(); assert.equal((await pending).status(), 200);
  await page.waitForURL('**/dashboard/buyer');
}
async function logout() {
  await page.goto(base + '/dashboard/buyer', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'خروج از حساب', exact: true }).click();
  await page.waitForURL(base + '/');
}
const privateVisible = async (target, role) => {
  await target.getByText(fixture[role].marker, { exact: true }).waitFor();
  assert.ok(!(await target.locator('body').innerText()).includes(fixture[role === 'alpha' ? 'beta' : 'alpha'].marker));
};
try {
  fixture = control('seed'); browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', e => errors.push(e.message));
  const config = page.waitForResponse(r => r.url().includes('/operations/public/')); await page.goto(base + '/login');
  assert.equal(new URL((await config).url()).origin, 'http://localhost:8001'); await login('alpha');
  await step('buyer cannot open privileged dashboards by changing the URL', async () => {
    for (const route of ['/dashboard/admin/users', '/dashboard/seller/listings', '/dashboard/gallery', '/dashboard/agency', '/dashboard/expert', '/dashboard/smart-id', '/organization']) {
      await page.goto(base + route, { waitUntil: 'domcontentloaded' });
      await page.getByText('این پنل برای نقش حساب شما در دسترس نیست.', { exact: true }).waitFor();
    }
    secondary = await context.newPage(); secondary.setDefaultTimeout(45000); secondary.on('pageerror', e => errors.push(e.message));
    await secondary.goto(base + '/dashboard/buyer/notifications', { waitUntil: 'domcontentloaded' }); await privateVisible(secondary, 'alpha');
  });
  await step('logout clears private information from a second already-open tab', async () => {
    await logout(); await secondary.getByText(fixture.alpha.marker, { exact: true }).waitFor({ state: 'hidden', timeout: 6000 });
    assert.equal(await secondary.evaluate(() => localStorage.getItem('azadgozar-refresh-token')), null);
    assert.equal(await secondary.evaluate(() => JSON.parse(localStorage.getItem('azadgozar-auth')).state.currentUser), null);
  });
  await step('login to the next account refreshes other tabs without showing the old account', async () => {
    await login('beta'); await privateVisible(secondary, 'beta');
    await page.goto(base + '/dashboard/buyer/complaints', { waitUntil: 'domcontentloaded' }); await privateVisible(page, 'beta');
  });
  await step('a delayed private response from the previous account is cancelled and cannot populate the next one', async () => {
    await logout(); await login('alpha'); await privateVisible(secondary, 'alpha');
    let captured = false;
    await secondary.route('**/operations/listing-alerts/?page=1', async route => {
      if (captured) return route.continue();
      captured = true;
      const response = await route.fetch(); held = true; await new Promise(resolve => { release = resolve; });
      try { await route.fulfill({ response }); } catch { /* Request was cancelled on account change. */ }
    });
    await secondary.goto(base + '/alerts', { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 100 && !held; i++) await page.waitForTimeout(100);
    assert.ok(held);
    await logout(); await login('beta'); release(); await secondary.unroute('**/operations/listing-alerts/?page=1');
    await secondary.getByRole('heading', { name: fixture.beta.marker, exact: true }).waitFor();
    assert.ok(!(await secondary.locator('body').innerText()).includes(fixture.alpha.marker));
    await secondary.reload({ waitUntil: 'domcontentloaded' }); await privateVisible(secondary, 'beta');
    await secondary.screenshot({ path: out + '/second-account.png', fullPage: true });
  });
  await step('reload and browser history keep data scoped to the current account', async () => {
    await page.goto(base + '/dashboard/buyer/notifications', { waitUntil: 'domcontentloaded' }); await privateVisible(page, 'beta');
    await page.goto(base + '/dashboard/buyer/complaints', { waitUntil: 'domcontentloaded' }); await privateVisible(page, 'beta');
    await page.goBack({ waitUntil: 'domcontentloaded' }); await privateVisible(page, 'beta');
    await logout(); await secondary.getByText(fixture.beta.marker, { exact: true }).waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  });
} finally { if (release) release(); await save(); if (browser) await browser.close(); if (fixture) console.log('CLEANUP ' + JSON.stringify(control('cleanup'))); }
