import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.BROWSER_BASE_URL || 'http://localhost:3000';
const output = 'artifacts/browser-audit';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [];
try {
  for (const width of [1440, 390, 768, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const path of width === 768 || width === 320 ? ['/'] : ['/', '/cars', '/login', '/compare', '/favorites', '/galleries', '/services', '/contact', '/dashboard/admin']) {
      const errors = [], failed = [];
      const onError = error => errors.push(error.message);
      const onResponse = response => { if (response.status() >= 400) failed.push({ status: response.status(), url: response.url() }); };
      page.on('pageerror', onError); page.on('response', onResponse);
      await page.goto(base + path, { waitUntil: 'networkidle', timeout: 90000 });
      await page.locator('main').first().waitFor();
      await page.waitForFunction(() => {
        const main = document.querySelector('main');
        return main && main.textContent.trim().length > 15 && !/(در حال دریافت آگهی‌های واقعی|در حال دریافت برندها|در حال بارگذاری صفحه|در حال دریافت\.\.\.)/.test(main.textContent);
      }, null, { timeout: 30000 });
      // Mount deferred sections as an actual visitor scrolls through the page.
      if (path === '/') {
        for (let y = 0; y < await page.evaluate(() => document.documentElement.scrollHeight); y += 650) {
          await page.evaluate(y => scrollTo(0, y), y);
          await page.waitForTimeout(100);
        }
        await page.waitForLoadState('networkidle');
      }
      const layout = await page.evaluate(() => ({ mainCount: document.querySelectorAll('main').length, viewport: innerWidth, width: document.documentElement.scrollWidth,
        overflow: Array.from(document.querySelectorAll('main *')).filter(el => {
          const r = el.getBoundingClientRect();
          return r.width && (r.left < -2 || r.right > innerWidth + 2) && getComputedStyle(el).position !== 'absolute';
        }).slice(0, 8).map(el => ({ tag: el.tagName, class: String(el.className).slice(0, 130) })) }));
      const text = (await page.locator('main').first().innerText()).slice(0, 350);
      await page.evaluate(() => scrollTo(0, 0));
      const name = `${width}-${path.replaceAll('/', '-').replace(/^-|-$/g, '') || 'home'}`;
      if (path === '/' || path === '/cars' || path === '/login') await page.screenshot({ path: `${output}/${name}.png`, fullPage: path === '/' });
      const result = { width, path, errors, failed, layout, text };
      results.push(result); console.log(JSON.stringify({ width, path, errors: errors.length, failed: failed.length, rootWidth: layout.width, mainCount: layout.mainCount }));
      page.off('pageerror', onError); page.off('response', onResponse);
    }
    await context.close();
  }
} finally { await browser.close(); }
await writeFile(`${output}/public-results.json`, JSON.stringify(results, null, 2));
if (results.some(result => result.errors.length || result.layout.mainCount !== 1 || result.layout.width > result.width + 2 || result.failed.some(failure => !(failure.status === 404 && failure.url.includes('/content/contact/'))))) process.exitCode = 1;
