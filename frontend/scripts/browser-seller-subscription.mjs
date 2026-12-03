import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/admin-plans-browser.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const base = 'http://localhost:3002';
const errors = [], results = [];
await mkdir('artifacts/browser-audit', { recursive: true });
async function account(key) {
  const auth = fixture[key];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.route('http://localhost:8000/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' } });
    return route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  await context.addInitScript(auth => {
    localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'فروشنده آزمون', role: 'seller', dashboardPage: 'seller-dashboard', avatar: 'ف' } }, version: 0 }));
  }, auth);
  const page = await context.newPage(); page.setDefaultTimeout(60_000); page.on('pageerror', error => errors.push(error.message));
  return { context, page, auth, panel: page.getByRole('region', { name: 'وضعیت اشتراک فروشنده', exact: true }) };
}
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS '+name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); throw error; }
  finally { await writeFile('artifacts/browser-audit/seller-subscription-results.json', JSON.stringify({ results, errors }, null, 2)); }
}
let seller, reserved;
try {
  seller = await account('seller');
  await step('expired personal plan, explicit free renewal and persistence', async () => {
    const { page, panel, auth, context } = seller;
    const posts = []; page.on('request', r => { if (r.url().includes('/catalog/listing-plan/') && r.method() === 'POST') posts.push(r); });
    await page.goto(base+'/dashboard/seller/subscription', { waitUntil: 'domcontentloaded' });
    await panel.getByText('پایان‌یافته', { exact: true }).waitFor();
    assert.equal(posts.length, 0);
    await panel.getByText('پایان دورهٔ قبلی:', { exact: false }).waitFor();
    const waiting = page.waitForResponse(r => r.url().includes('/catalog/listing-plan/') && r.request().method() === 'POST');
    await panel.getByRole('button', { name: 'فعال‌سازی دورهٔ رایگان جدید', exact: true }).click();
    assert.equal((await waiting).status(), 200);
    await panel.getByText('فعال', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'ثبت آگهی با سهمیهٔ موجود', exact: true }).waitFor();
    assert.equal(posts.length, 1);
    const wallet = await context.request.get('http://localhost:8001/api/v1/operations/wallet/', { headers: { Authorization: 'Bearer '+auth.access } });
    assert.equal(wallet.status(), 200); assert.equal(Number((await wallet.json()).available), 20_000_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await panel.getByText('فعال', { exact: true }).waitFor();
    assert.equal(posts.length, 1);
    assert.equal(await panel.getByRole('button', { name: /فعال‌سازی/ }).count(), 0);
  });
  reserved = await account('reserved');
  await step('reserved quota blocks new listing and offers existing ad management', async () => {
    const { page, panel } = reserved;
    await page.goto(base+'/dashboard/seller/subscription', { waitUntil: 'domcontentloaded' });
    await panel.getByText('سهمیه برای آگهی در انتظار بررسی رزرو شده است.', { exact: false }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'ثبت آگهی با سهمیهٔ موجود', exact: true }).count(), 0);
    await panel.getByRole('button', { name: 'ویرایش آگهی این دوره', exact: true }).waitFor();
    await panel.getByRole('button', { name: 'مدیریت آگهی‌های من', exact: true }).click();
    await page.waitForURL('**/dashboard/seller/listings');
  });
  await step('mobile subscription: dates, quota and no horizontal overflow', async () => {
    const { page, panel } = seller;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base+'/dashboard/seller/subscription', { waitUntil: 'domcontentloaded' });
    await panel.getByText('پایان اشتراک', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await page.screenshot({ path: 'artifacts/browser-audit/seller-subscription-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  for (const account of [seller, reserved].filter(Boolean)) await account.page.screenshot({ path: `artifacts/browser-audit/seller-subscription-failure-${account.auth.id}.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await writeFile('artifacts/browser-audit/seller-subscription-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
