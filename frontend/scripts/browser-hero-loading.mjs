// Fresh browser contexts and synthetic APIs only; no real user, content or analytics writes.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = process.env.AUDIT_BASE || 'http://localhost:3002';
const manifest = JSON.parse(await readFile('src/lib/hero-model-assets.json', 'utf8'));
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--enable-unsafe-swiftshader'] });
const results = [];
await mkdir('artifacts/browser-audit/hero-models', { recursive: true });
try {
  for (const scenario of [{ name: 'desktop-3d', width: 1440 }, { name: 'mobile', width: 390 }, { name: 'reduced-motion', width: 1440, reduced: true }, { name: 'data-saver', width: 1440, saveData: true }, { name: 'admin-banner', width: 1440, banner: true }]) {
    const context = await browser.newContext({ viewport: { width: scenario.width, height: 1000 }, reducedMotion: scenario.reduced ? 'reduce' : 'no-preference', deviceScaleFactor: 1 });
    if (scenario.saveData) await context.addInitScript(() => Object.defineProperty(navigator, 'connection', { configurable: true, value: Object.assign(new EventTarget(), { saveData: true, effectiveType: '4g' }) }));
    await context.route('**/api/v1/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      const headers = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'cache-control': 'no-store' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (path === '/api/v1/operations/public/') return route.fulfill({ headers, json: { settings: { site_name: 'آزادگذر', newsletter_enabled: false }, stats: {}, banners: scenario.banner ? [{ id: 777, title: 'تصویر مدیر', image_alt: 'تصویر مدیر', image: '/images/hero-light-3d/assets/mercedes-640.webp', target_path: '/cars' }] : [] } });
      return route.fulfill({ headers, json: { results: [], count: 0, next: null, previous: null } });
    });
    const page = await context.newPage(), requests = [], reads = [], errors = [];
    page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (new URL(request.url()).pathname.endsWith('.glb')) requests.push(new URL(request.url()).pathname); });
    page.on('response', response => { const path = new URL(response.url()).pathname; if (path.endsWith('.glb')) reads.push(response.body().then(bytes => ({ path, bytes: bytes.length, status: response.status() }))); });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 180000 });
    const hero = page.locator('[data-home-hero]'); await hero.waitFor(); await hero.hover();
    if (scenario.name === 'desktop-3d') {
      await hero.locator('.hero-3d-canvas.opacity-100 canvas').waitFor({ timeout: 180000 });
      const loaded = await Promise.all(reads);
      assert.deepEqual([...new Set(requests)].sort(), Object.values(manifest).map(model => model.path).sort());
      for (const asset of loaded) { const model = Object.values(manifest).find(model => model.path === asset.path); assert(model); assert.equal(asset.status, 200); assert.equal(asset.bytes, model.bytes); }
      assert(loaded.reduce((sum, asset) => sum + asset.bytes, 0) <= Object.values(manifest).reduce((sum, model) => sum + model.bytes, 0) * 1.1);
      await hero.getByRole('button', { name: 'اسلاید بعدی', exact: true }).click(); await hero.getByRole('heading', { name: 'تمام اطلاعات خودروی شما، در یک هویت دیجیتال ماندگار', exact: true }).waitFor();
      await hero.getByRole('button', { name: 'اسلاید قبلی', exact: true }).click(); await hero.getByRole('heading', { name: 'آزادگذر؛ فراتر از یک انتخاب', exact: true }).waitFor();
      results.push({ ...scenario, loaded, carousel: true });
    } else {
      if (scenario.banner) await hero.getByRole('img', { name: 'تصویر مدیر', exact: true }).waitFor();
      else { await hero.locator('.hero-3d-poster img').evaluate(image => image.decode()); await hero.getByRole('button', { name: 'اسلاید بعدی', exact: true }).click(); await page.waitForFunction(() => document.querySelector('.hero-3d-poster img')?.currentSrc.includes('bentley-')); }
      // Wait past the idle-start deadline so this actually proves that the heavy path stays off.
      await page.waitForTimeout(3300);
      assert.deepEqual(requests, []); assert.equal(await hero.locator('canvas').count(), 0);
      results.push({ ...scenario, modelRequests: 0 });
    }
    assert.deepEqual(errors, []); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: `artifacts/browser-audit/hero-models/home-${scenario.name}.png` });
    console.log(`PASS ${scenario.name}: ${requests.length} optimized GLB requests; no runtime errors or horizontal overflow`);
    await context.close();
  }
} finally { await writeFile('artifacts/browser-audit/hero-models/loading-results.json', JSON.stringify(results, null, 2)); await browser.close(); }
