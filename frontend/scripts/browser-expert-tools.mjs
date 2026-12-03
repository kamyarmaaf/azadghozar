import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const data = JSON.parse(await readFile('../backend/artifacts/ops/expert-tools-browser.json', 'utf8'));
assert.ok(data.prefix.startsWith('expert-browser-'));
const base = 'http://127.0.0.1:8000'; const results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
async function open(role, path) {
  const auth = data[role];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.route('**/api/v1/**', async route => {
    const response = await route.fetch({ url: route.request().url().replace(new URL(route.request().url()).origin, 'http://localhost:8001'), headers: { ...route.request().headers(), host: new URL(route.request().url()).host } });
    await route.fulfill({ response });
  });
  await context.addInitScript(({ auth, role }) => {
    localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'آزمون کارشناس', role, avatar: 'آ', dashboardPage: role+'-dashboard' } }, version: 0 }));
  }, { auth, role });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(45000);
  await page.goto(base+path, { waitUntil: 'domcontentloaded' });
  return { context, page };
}
try {
  const { context, page } = await open('expert', '/dashboard/expert');
  try {
    const stats = page.getByRole('region', { name: 'آمار کلی مأموریت‌ها' });
    await stats.getByText('۲۶', { exact: true }).waitFor();
    const waiting = page.waitForResponse(r => r.url().includes('/service-requests/expert/') && new URL(r.url()).searchParams.get('q') === 'Needle');
    await page.getByRole('textbox', { name: 'جست‌وجوی مأموریت‌ها' }).fill('Needle'); await waiting;
    assert.equal(await stats.getByText('۲۶', { exact: true }).isVisible(), true);
    await page.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'ثبت گزارش کارشناسی', exact: true });
    await dialog.getByRole('textbox', { name: 'گزارش کارشناسی', exact: true }).fill('گزارش تصویری آزمون مرورگر');
    await dialog.getByLabel('پیوست گزارش کارشناسی', { exact: true }).setInputFiles({ name: 'inspection.png', mimeType: 'image/png', buffer: await sharp({ create: { width: 30, height: 20, channels: 3, background: '#c8a86b' } }).png().toBuffer() });
    const saved = page.waitForResponse(r => r.url().includes('/service-requests/expert/'+data.target+'/') && r.request().method() === 'PATCH');
    await dialog.getByRole('button', { name: 'ثبت گزارش و تکمیل', exact: true }).click();
    const response = await saved; assert.equal(response.status(), 200, await response.text());
    const file = (await response.json()).report_attachments[0]; assert.ok(file.id);
    await dialog.waitFor({ state: 'hidden' });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'دریافت inspection.png', exact: true }).click();
    assert.equal((await download).suggestedFilename(), 'inspection.png');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    await page.screenshot({ path: 'artifacts/browser-audit/expert-tools-mobile.png' });
    results.push('global summary, server search, private image report, download and mobile');
    console.log('PASS expert: '+results[0]);
  } finally { await context.close(); }
  const { context: buyer, page: buyerPage } = await open('buyer', '/dashboard/buyer/requests');
  try {
    // The target is intentionally the oldest request, beyond the first 20 rows.
    await buyerPage.getByRole('navigation', { name: 'صفحه‌بندی درخواست‌های خدمات' }).getByRole('button', { name: 'بعدی', exact: true }).click();
    await buyerPage.getByRole('button', { name: 'دریافت inspection.png', exact: true }).waitFor();
    const download = buyerPage.waitForEvent('download');
    await buyerPage.getByRole('button', { name: 'دریافت inspection.png', exact: true }).click();
    assert.equal((await download).suggestedFilename(), 'inspection.png');
    results.push('requester sees and downloads the real report beyond page one'); console.log('PASS requester sees and downloads the report beyond page one');
  }
  finally { await buyer.close(); }
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/expert-tools-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
