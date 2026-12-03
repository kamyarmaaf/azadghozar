import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const base = process.env.AUDIT_BASE || 'http://127.0.0.1:8000';
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [];
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    let release, received;
    const held = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { received = resolve; });
    let finished = false;
    await page.route('**/api/v1/operations/public/', async route => {
      received();
      await held;
      await route.continue();
      finished = true;
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await started;
    const hero = page.locator('[data-home-hero]');
    await hero.getByRole('heading', { name: 'آزادگذر؛ فراتر از یک انتخاب', exact: true }).waitFor();
    const poster = hero.locator('.hero-3d-poster img');
    await poster.waitFor();
    await poster.evaluate(image => image.decode());
    assert.equal(finished, false, 'Hero must render before the settings request finishes');
    const image = await poster.evaluate(node => ({ source: node.currentSrc, width: node.naturalWidth }));
    assert.ok(image.source.endsWith(width === 390 ? 'mercedes-640.webp' : 'mercedes-960.webp'), JSON.stringify(image));
    assert.ok(!requests.some(path => /hero-light-3d.*\.(png|glb)$/.test(path)), 'No original PNG or model on the reduced-motion path');
    release();
    await page.waitForResponse(response => response.url().endsWith('/api/v1/operations/public/'));
    await hero.getByRole('button', { name: 'اسلاید بعدی', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.hero-3d-poster img')?.currentSrc.includes('bentley-'));
    await hero.getByRole('button', { name: 'اسلاید قبلی', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.hero-3d-poster img')?.currentSrc.includes('mercedes-'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(errors, []);
    await page.screenshot({ path: `artifacts/browser-audit/home-speed-${width}.png` });
    results.push({ width, settingsHeldWhileHeroVisible: true, poster: image, controls: true, errors });
    console.log(`PASS ${width}px: hero before slow API, responsive WebP, carousel, no overflow or runtime errors`);
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [], modelRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().endsWith('.glb')) modelRequests.push(request.url()); });
  await page.route('**/api/v1/operations/public/', async route => {
    const response = await route.fetch();
    const data = await response.json();
    // Browser-only fixtures: no settings or uploaded files are changed on the server.
    data.banners = [
      { id: 901, title: 'بنر آزمایشی تصویر', image_alt: 'تصویر مدیر', image: '/images/hero-light-3d/assets/mercedes-640.webp', target_path: '/cars' },
      { id: 902, title: 'بنر آزمایشی ویدئو', image: null, video: '/test-browser-only.mp4', target_path: '/videos' },
    ];
    await route.fulfill({ response, json: data });
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const hero = page.locator('[data-home-hero]');
  await hero.getByRole('img', { name: 'تصویر مدیر', exact: true }).waitFor();
  assert.equal(await hero.locator('a').first().getAttribute('href'), '/cars');
  await hero.getByRole('button', { name: 'اسلاید بعدی', exact: true }).click();
  await hero.locator('video[aria-label="بنر آزمایشی ویدئو"]').waitFor();
  assert.equal(await hero.locator('video').getAttribute('preload'), 'none');
  assert.deepEqual(modelRequests, []);
  assert.deepEqual(errors, []);
  results.push({ adminBanners: true, imageLink: true, videoControls: true, errors });
  console.log('PASS published image/video banners still replace default hero and avoid 3D downloads');
  await context.close();
} finally {
  await writeFile('artifacts/browser-audit/home-speed-results.json', JSON.stringify(results, null, 2));
  await browser.close();
}
