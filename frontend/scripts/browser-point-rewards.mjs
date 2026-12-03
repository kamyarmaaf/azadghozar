import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/point-rewards-browser.json', 'utf8'));
assert.ok(fixture.prefix.startsWith('points-browser-'));
const base = 'http://localhost:3002', results = [], errors = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
await mkdir('artifacts/browser-audit', { recursive: true });
async function session(role) {
  const auth = fixture[role];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.route('http://localhost:8000/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' } });
    await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  await context.addInitScript(auth => {
    localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
    const dashboardPage = ['org', 'free_zone_supervisor'].includes(auth.role) ? 'org-panel' : auth.role === 'smart_id_operator' ? 'smart-id-dashboard' : auth.role+'-dashboard';
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'امتیاز '+auth.role, role: auth.role, dashboardPage, avatar: 'ا' } }, version: 0 }));
  }, auth);
  const page = await context.newPage(); page.setDefaultTimeout(60_000); page.on('pageerror', e => errors.push(e.message));
  return { page, context };
}
const admin = await session('admin'), buyer = await session('buyer');
const panel = () => buyer.page.getByRole('region', { name: 'مصرف امتیازها', exact: true });
const modal = () => buyer.page.getByRole('dialog');
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS '+name); }
  catch (e) { results.push({ name, passed: false, error: e.message }); await buyer.page.screenshot({ path: 'artifacts/browser-audit/points-buyer-failure.png', fullPage: true }); await admin.page.screenshot({ path: 'artifacts/browser-audit/points-admin-failure.png', fullPage: true }); console.error((await buyer.page.locator('body').innerText()).slice(-3500)); throw e; }
  finally { await writeFile('artifacts/browser-audit/point-rewards-results.json', JSON.stringify({ results, errors }, null, 2)); }
}
async function rates(boost, credit) {
  const form = admin.page.getByRole('form', { name: 'تنظیمات عمومی سایت', exact: true });
  await form.getByLabel('هزینه امتیازی یک بوست', { exact: true }).fill(String(boost));
  await form.getByLabel('هزینه امتیازی یک اعتبار آگهی', { exact: true }).fill(String(credit));
  const response = admin.page.waitForResponse(r => r.url().includes('/operations/settings/') && r.request().method() === 'PATCH');
  await form.getByRole('button', { name: 'ذخیره تنظیمات', exact: true }).click();
  assert.equal((await response).status(), 200);
  await admin.page.getByText('تنظیمات ذخیره شد.', { exact: true }).waitFor();
}
try {
  await step('administrator configures real reward costs', async () => {
    await admin.page.goto(base+'/dashboard/admin/settings', { waitUntil: 'domcontentloaded' });
    await rates(10, 20);
  });
  await step('boost target pagination, server search and real points debit', async () => {
    await buyer.page.goto(base+'/dashboard/buyer/referral', { waitUntil: 'domcontentloaded' });
    await panel().getByRole('button', { name: 'دریافت بوست', exact: true }).click();
    const options = () => modal().getByRole('group', { name: 'انتخاب آگهی', exact: true }).getByRole('button');
    await options().first().waitFor(); assert.equal(await options().count(), 20);
    await modal().getByRole('button', { name: 'بعدی', exact: true }).click();
    await options().first().waitFor(); assert.equal(await options().count(), 5);
    await modal().getByLabel('جست‌وجوی آگهی برای بوست', { exact: true }).fill('پاداش buyer 00');
    await options().first().waitFor(); assert.equal(await options().count(), 1);
    await options().first().click();
    const response = buyer.page.waitForResponse(r => r.url().includes('/rewards/redeem/') && r.request().method() === 'POST');
    await modal().getByRole('button', { name: 'تأیید مصرف ۱۰ امتیاز', exact: true }).click();
    const result = await response; assert.equal(result.status(), 201); assert.equal((await result.json()).balance, 90);
    await modal().waitFor({ state: 'hidden' });
    await panel().getByText('یک بوست آگهی با کسر ۱۰ امتیاز ثبت شد.', { exact: true }).waitFor();
  });
  await step('extra listing credit changes actual quota and receipt pages stay bounded', async () => {
    await panel().getByRole('button', { name: 'دریافت اعتبار آگهی', exact: true }).click();
    const response = buyer.page.waitForResponse(r => r.url().includes('/rewards/redeem/') && r.request().method() === 'POST');
    await modal().getByRole('button', { name: 'تأیید مصرف ۲۰ امتیاز', exact: true }).click();
    const result = await response; assert.equal(result.status(), 201); assert.equal((await result.json()).balance, 70);
    await modal().waitFor({ state: 'hidden' });
    const history = panel().getByRole('region', { name: 'سابقه مصرف امتیاز', exact: true });
    await history.getByRole('listitem').first().waitFor(); assert.equal(await history.getByRole('listitem').count(), 20);
    await history.getByRole('button', { name: 'بعدی', exact: true }).click();
    await history.getByRole('listitem').first().waitFor(); assert.equal(await history.getByRole('listitem').count(), 7);
    const plan = buyer.page.waitForResponse(r => r.url().includes('/catalog/listing-plan/') && r.request().method() === 'GET');
    await panel().getByRole('button', { name: 'ثبت آگهی با اعتبار پاداش', exact: true }).click();
    const quota = await (await plan).json(); assert.equal(quota.point_credits_remaining, 1); assert.equal(quota.remaining, 1);
  });
  await step('changed cost requires a fresh confirmation; disabled reward cannot be redeemed', async () => {
    await buyer.page.goto(base+'/dashboard/buyer/referral', { waitUntil: 'domcontentloaded' });
    await panel().getByRole('button', { name: 'دریافت اعتبار آگهی', exact: true }).click();
    await rates(10, 25);
    const response = buyer.page.waitForResponse(r => r.url().includes('/rewards/redeem/') && r.request().method() === 'POST');
    await modal().getByRole('button', { name: 'تأیید مصرف ۲۰ امتیاز', exact: true }).click();
    assert.equal((await response).status(), 409); await modal().waitFor({ state: 'hidden' });
    await panel().getByText(/هزینه امتیازی تغییر کرده/).waitFor();
    await rates(10, 0);
    await buyer.page.reload({ waitUntil: 'domcontentloaded' });
    await panel().getByText('مدیر هنوز این مزیت را فعال نکرده است.', { exact: true }).waitFor();
    assert.equal(await panel().getByRole('button', { name: 'دریافت اعتبار آگهی', exact: true }).isDisabled(), true);
    await rates(10, 20);
  });
  await step('shared rewards load in every role dashboard without horizontal mobile overflow', async () => {
    const paths = { seller: '/dashboard/seller/referral', gallery: '/dashboard/gallery/referral', agency: '/dashboard/agency/referral', expert: '/dashboard/expert/referral', smart_id_operator: '/dashboard/smart-id/referral', org: '/organization/referral', free_zone_supervisor: '/organization/referral', admin: '/dashboard/admin/referral' };
    for (const [role, path] of Object.entries(paths)) {
      const { page, context } = await session(role);
      try {
        await page.setViewportSize({ width: 390, height: 844 }); await page.goto(base+path, { waitUntil: 'domcontentloaded' });
        const shared = page.getByRole('region', { name: 'مصرف امتیازها', exact: true });
        await shared.getByRole('button', { name: 'دریافت اعتبار آگهی', exact: true }).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), role);
        if (role === 'seller') await page.screenshot({ path: 'artifacts/browser-audit/point-rewards-mobile.png', fullPage: true });
      } finally { await context.close(); }
    }
  });
  await step('leaving cancels pending reward reads', async () => {
    await buyer.page.goto(base+'/dashboard/buyer/referral', { waitUntil: 'domcontentloaded' });
    await panel().getByRole('button', { name: 'دریافت بوست', exact: true }).waitFor();
    let started, release; const start = new Promise(resolve => { started = resolve; }); const gate = new Promise(resolve => { release = resolve; });
    await buyer.context.route('http://localhost:8000/api/v1/auth/referrals/rewards/targets/**', async route => {
      if (route.request().method() !== 'GET') return route.fallback(); started(); await gate;
      await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') }).catch(() => {});
    });
    const failed = buyer.page.waitForEvent('requestfailed', r => r.url().includes('/rewards/targets/')); failed.catch(() => {});
    await panel().getByRole('button', { name: 'دریافت بوست', exact: true }).click(); await start;
    try { await buyer.page.keyboard.press('Escape'); await modal().waitFor({ state: 'hidden' }); await failed; }
    finally { release(); }
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/point-rewards-results.json', JSON.stringify({ results, errors }, null, 2)); await browser.close();
}
