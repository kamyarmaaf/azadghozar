import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const output = fileURLToPath(new URL('../artifacts/home-reference/', import.meta.url)); await mkdir(output, { recursive: true });
const results = [];
const widths = process.env.HOME_VIEWPORTS ? process.env.HOME_VIEWPORTS.split(',').map(Number) : [1440, 1280, 1024, 768, 390, 320];
try {
 for (const width of widths) {
  const context = await browser.newContext({ viewport: { width, height: 960 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); const errors = [], failed = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) failed.push({ status: response.status(), url: response.url() }); });
  await page.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 90000 });
  await page.getByRole('region', { name: 'معرفی آزادگذر', exact: true }).waitFor();
  for (let y = 0; y < await page.evaluate(() => document.documentElement.scrollHeight); y += 700) { await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y); await page.waitForTimeout(100); }
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].filter(image => image.complete).map(image => image.decode().catch(() => {}))); scrollTo({ top: 0, behavior: 'instant' }); });
  await page.screenshot({ path: `${output}/${width}-home.png`, fullPage: true });
  await page.screenshot({ path: `${output}/${width}-hero.png` });
  const rootWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.equal(rootWidth, width); assert.deepEqual(errors, []); assert.deepEqual(failed, []);
  assert.equal(await page.locator('main').count(), 1);
  if (width === 1440 || width === 390) {
    const hero = page.getByRole('region', { name: 'معرفی آزادگذر', exact: true });
    if (await hero.getByRole('button', { name: 'اسلاید بعدی', exact: true }).isEnabled()) {
      await hero.getByRole('button', { name: 'اسلاید بعدی', exact: true }).click();
      await hero.getByRole('heading', { name: 'تمام اطلاعات خودروی شما، در یک هویت دیجیتال ماندگار', exact: true }).waitFor();
      await hero.getByRole('button', { name: 'اسلاید قبلی', exact: true }).click();
    }
    const response = page.waitForResponse(response => response.url().includes('/catalog/listings/') && new URL(response.url()).searchParams.get('price_min') === '3000000000');
    await page.getByRole('button', { name: 'مشاهده خودروهای ۳ تا ۷ میلیارد', exact: true }).click();
    const result = await response; assert.equal(result.status(), 200);
    assert.equal(new URL(result.url()).searchParams.get('price_max'), '7000000000');
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle' });
    const body = page.getByRole('region', { name: 'دسته‌بندی نوع بدنه', exact: true });
    const sedan = body.getByRole('button', { name: 'سدان', exact: true });
    if (await sedan.count()) { await sedan.click(); await page.waitForURL(url => url.pathname === '/cars' && url.searchParams.getAll('body').includes('سدان')); }
  }
  results.push({ width, rootWidth, errors, failed, passed: true });
  console.log('PASS home reference layout and links at ' + width);
  await context.close();
 }
} finally { await writeFile(output + (process.env.HOME_VIEWPORTS ? '/results-' + widths.join('-') + '.json' : '/results.json'), JSON.stringify(results, null, 2)); await browser.close(); }
