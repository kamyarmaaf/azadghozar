import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const auth = JSON.parse(await readFile('../backend/artifacts/ops/org-directory-browser.json', 'utf8'));
assert.ok(auth.prefix.startsWith('org-directory-browser-'));
const base = 'http://127.0.0.1:8000', results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url());
  const response = await route.fetch({ url: request.url().replace(url.origin, 'http://localhost:8001'), headers: { ...request.headers(), host: url.host } });
  await route.fulfill({ response });
});
await context.addInitScript(auth => {
  localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
  localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, role: 'org', name: 'آزمون سازمانی', dashboardPage: 'org-panel', avatar: 'س' } }, version: 0 }));
}, auth);
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
try {
  for (const kind of ['listings', 'businesses']) {
    const name = kind === 'listings' ? 'فهرست آگهی‌های سازمانی' : 'فهرست مجموعه‌های سازمانی';
    const panel = page.getByRole('region', { name, exact: true });
    const received = params => page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === `/api/v1/operations/organization/${kind}/` && Object.entries(params).every(([key, value]) => url.searchParams.get(key) === value);
    });
    const rows = count => page.waitForFunction(({ name, count }) => document.querySelector(`section[aria-label="${name}"]`)?.querySelectorAll('article').length === count, { name, count });
    let waiting = received({ page: '1' });
    await page.goto(`${base}/organization/${kind}`, { waitUntil: 'domcontentloaded' });
    const first = await (await waiting).json(); await rows(20);
    waiting = received({ page: '2' }); await panel.getByRole('button', { name: 'بعدی', exact: true }).click();
    const second = await (await waiting).json();
    assert.ok(second.results.length > 0 && second.results.length <= 20);
    assert.ok(second.results.every(row => !first.results.some(previous => previous.id === row.id)));
    await rows(second.results.length);
    // Existing test data may remain in the shared test DB; use this fixture's ID.
    const term = kind === 'listings' ? `BMW Needle ${auth.listing}` : `Needle LIC-NEEDLE ${auth.business}`;
    waiting = received({ page: '1', q: term }); await panel.getByRole('textbox', { name: 'جست‌وجو', exact: true }).fill(term);
    const found = await (await waiting).json(); assert.deepEqual(found.results.map(row => row.id), [auth[kind === 'listings' ? 'listing' : 'business']]); await rows(1);
    waiting = received({ city: 'شیراز' }); await panel.getByRole('textbox', { name: 'شهر', exact: true }).fill('شیراز'); await waiting;
    if (kind === 'listings') {
      waiting = received({ plate_type: 'temporary_import' }); await panel.getByRole('combobox', { name: 'نوع پلاک', exact: true }).selectOption('temporary_import'); await waiting;
      await panel.locator('summary').click();
      waiting = received({ price_max: '4000000000' }); await panel.getByRole('textbox', { name: 'حداکثر قیمت (تومان)', exact: true }).fill('۴٬۰۰۰٬۰۰۰٬۰۰۰'); assert.equal((await waiting).status(), 200); await rows(1);
    } else {
      waiting = received({ business_kind: 'agency' }); await panel.getByRole('combobox', { name: 'نوع مجموعه', exact: true }).selectOption('agency'); await waiting;
      waiting = received({ license_state: 'expired' }); await panel.getByRole('combobox', { name: 'تاریخ اعتبار مدرک', exact: true }).selectOption('expired'); await waiting; await rows(1);
      waiting = received({ verification_status: 'verified' }); await panel.getByRole('combobox', { name: 'وضعیت بررسی', exact: true }).selectOption('verified'); await waiting;
      await panel.getByText('موردی مطابق فیلترها پیدا نشد.', { exact: true }).waitFor();
    }
    waiting = received({ page: '1', ordering: 'newest' }); await panel.getByRole('button', { name: 'پاک‌کردن فیلترها', exact: true }).click(); await waiting; await rows(20);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await page.screenshot({ path: `artifacts/browser-audit/org-directory-${kind}-mobile.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });
    results.push({ kind, passed: true }); console.log(`PASS ${kind}: bounded pages, global search, combined server filters, reset and mobile`);
  }
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/organization-directory-results.json', JSON.stringify({ results, errors }, null, 2));
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await context.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close(); await browser.close();
}
