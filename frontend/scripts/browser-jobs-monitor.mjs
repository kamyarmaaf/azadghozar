import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const auth = JSON.parse(await readFile('../backend/artifacts/ops/jobs-monitor-browser.json', 'utf8'));
assert.ok(auth.prefix.startsWith('jobs-browser-'));
const base = 'http://127.0.0.1:8000', endpoint = '/api/v1/operations/jobs/monitor/';
const errors = [], results = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
await context.route('**/api/v1/**', async route => {
  const response = await route.fetch({ url: route.request().url().replace(new URL(route.request().url()).origin, 'http://localhost:8001'), headers: { ...route.request().headers(), host: new URL(route.request().url()).host } });
  await route.fulfill({ response });
});
await context.addInitScript(auth => {
  localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
  localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, role: 'admin', name: 'مدیر آزمون', dashboardPage: 'admin-dashboard', avatar: 'م' } }, version: 0 }));
}, auth);
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
try {
  const received = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
  await page.goto(base+'/dashboard/admin/jobs', { waitUntil: 'domcontentloaded' });
  const response = await received; assert.equal(response.status(), 200); const snapshot = await response.json();
  assert.equal(snapshot.mode, 'cron'); assert.equal(snapshot.cron.status, 'stale'); assert.equal(snapshot.worker_responding, null);
  const panel = page.getByRole('region', { name: 'پایش کارهای پس‌زمینه', exact: true });
  await panel.getByText('اجرای اخیر به‌روز نیست', { exact: true }).waitFor();
  assert.equal(await panel.getByRole('article').count(), 6);
  assert.ok(snapshot.queues.find(row => row.key === 'broadcast').overdue > 0);
  assert.ok(!(await panel.innerText()).includes('PRIVATE MONITOR FIXTURE'));
  const updated = page.waitForResponse(r => new URL(r.url()).pathname === endpoint);
  await panel.getByRole('button', { name: 'به‌روزرسانی', exact: true }).click(); assert.equal((await updated).status(), 200);
  await panel.getByText('اجرای اخیر به‌روز نیست', { exact: true }).waitFor();
  results.push('real admin-only Cron API, stale heartbeat, queue counts and refresh'); console.log('PASS '+results.at(-1));
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
  await page.screenshot({ path: 'artifacts/browser-audit/jobs-monitor-mobile.png' });
  results.push('mobile layout without horizontal overflow'); console.log('PASS '+results.at(-1));
  await page.setViewportSize({ width: 1440, height: 1000 });
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  await page.route('**'+endpoint, async route => { entered(); await gate; await route.abort().catch(() => {}); });
  const failed = page.waitForEvent('requestfailed', { predicate: request => new URL(request.url()).pathname === endpoint });
  await panel.getByRole('button', { name: 'به‌روزرسانی', exact: true }).click(); await started;
  await page.getByRole('tab', { name: 'گزارش‌ها', exact: true }).click();
  await failed; release();
  results.push('leaving the tab aborts its read'); console.log('PASS '+results.at(-1));
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/jobs-monitor-results.json', JSON.stringify({ results, errors }, null, 2));
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close(); await browser.close();
}
