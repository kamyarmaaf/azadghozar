import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/business-listings-browser.json', 'utf8'));
assert.ok(fixture.prefix.startsWith('listings-browser-'));
const base = 'http://127.0.0.1:8000', results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
try {
  for (const kind of ['gallery', 'agency']) {
    const auth = fixture[kind];
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    // The integrated frontend stays on 8000; all API reads go to the isolated test backend.
    await context.route('**/api/v1/**', async route => {
      const response = await route.fetch({ url: route.request().url().replace(new URL(route.request().url()).origin, 'http://localhost:8001') });
      await route.fulfill({ response });
    });
    await context.addInitScript(({ auth, kind }) => {
      localStorage.setItem('azadgozar-access-token', auth.access);
      localStorage.setItem('azadgozar-refresh-token', auth.refresh);
      localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'آزمون مجموعه', role: kind, dashboardPage: kind+'-dashboard', avatar: 'آ' } }, version: 0 }));
    }, { auth, kind });
    const page = await context.newPage(); page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    const panel = page.locator('[role="tabpanel"][data-state="active"]');
    const search = page.getByRole('textbox', { name: 'جستجو در آگهی‌های مجموعه', exact: true });
    const status = page.getByRole('combobox', { name: 'وضعیت آگهی', exact: true });
    const responseFor = params => page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/v1/catalog/listings/' && Object.entries(params).every(([key, value]) => url.searchParams.get(key) === value);
    });
    async function rows(count) { await page.waitForFunction(n => document.querySelector('[role="tabpanel"][data-state="active"] tbody')?.children.length === n, count); }
    try {
      await page.goto(`${base}/dashboard/${kind}`, { waitUntil: 'domcontentloaded' });
      await search.waitFor(); await rows(25);
      let waiting = responseFor({ page: '2' });
      await page.getByRole('button', { name: 'صفحه بعد', exact: true }).click();
      assert.equal((await waiting).status(), 200); await rows(7);
      waiting = responseFor({ page: '1', q: 'BMW Needle شیراز' });
      await search.fill('BMW Needle شیراز');
      const filtered = await (await waiting).json();
      assert.deepEqual(filtered.results.map(row => row.id), [auth.target]); await rows(1);
      assert.equal(await page.getByRole('button', { name: 'صفحه بعد', exact: true }).isDisabled(), true);
      waiting = responseFor({ status: 'active' }); await status.selectOption('active'); await waiting;
      await panel.getByText('آگهی مطابق فیلترها پیدا نشد.', { exact: true }).waitFor();
      waiting = responseFor({ q: 'Camry', status: 'active' }); await search.fill('Camry'); await waiting; await rows(25);
      waiting = responseFor({ ordering: 'cheapest' });
      await page.getByRole('combobox', { name: 'مرتب‌سازی آگهی‌ها', exact: true }).selectOption('cheapest');
      const sorted = await (await waiting).json();
      const prices = sorted.results.map(row => Number(row.price)); assert.deepEqual(prices, [...prices].sort((a, b) => a-b));
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: `artifacts/browser-audit/business-listings-${kind}-mobile.png` });
      waiting = responseFor({ page: '1', ordering: 'newest' });
      await page.getByRole('button', { name: 'پاک‌کردن فیلترها', exact: true }).click(); await waiting; await rows(25);
      assert.equal(await search.inputValue(), '');
      results.push({ kind, passed: true });
      console.log(`PASS ${kind}: bounded pages, server search/status/sort, page reset, empty state and mobile`);
    } catch (error) {
      await page.screenshot({ path: `artifacts/browser-audit/business-listings-${kind}-failure.png`, fullPage: true });
      console.error((await page.locator('body').innerText()).slice(-2500));
      throw error;
    } finally { await context.close(); }
  }
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/business-listings-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
