import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.BROWSER_BASE_URL || 'http://localhost:3001';
const api = process.env.BROWSER_API_URL || 'http://localhost:8001/api/v1';
const mode = process.env.AUDIT_MODE || 'public';
const out = 'artifacts/mobile-release';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const results = [];
async function save() { await writeFile(`${out}/${mode}.json`, JSON.stringify({ base, mode, at: new Date().toISOString(), results }, null, 2)); }
async function audit(page, path, width, scroll = false) {
  const errors = [], failed = [], requests = [];
  const onError = e => errors.push(e.message);
  const onResponse = r => { if (r.status() >= 400) failed.push({ status: r.status(), url: r.url() }); };
  const onRequest = r => requests.push(r.url());
  page.on('pageerror', onError); page.on('response', onResponse); page.on('request', onRequest);
  try {
    const response = await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 120000 });
    if (response.status() >= 500) throw Error(`HTTP ${response.status()} while opening ${path}`);
    await page.waitForFunction(() => {
      const el = document.querySelector('main');
      return el && el.innerText.trim().length > 15 && !el.innerText.includes('در حال بارگذاری صفحه...') && !el.innerText.includes('در حال دریافت صفحه اصلی');
    }, null, { timeout: 40000 });
    await page.waitForTimeout(mode === 'performance' ? 4000 : 600);
    if (scroll) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < height; y += 700) { await page.evaluate(y => scrollTo(0, y), y); await page.waitForTimeout(80); }
      await page.waitForTimeout(500); await page.evaluate(() => scrollTo(0, 0));
    }
    const data = await page.evaluate(() => {
      const viewport = innerWidth, rootWidth = document.documentElement.scrollWidth;
      const overflow = [...document.querySelectorAll('main *')].filter(el => {
        const r = el.getBoundingClientRect();
        if (!r.width || getComputedStyle(el).position === 'absolute' || getComputedStyle(el).position === 'fixed') return false;
        if (el.closest('[data-slot="scroll-area-viewport"], [data-slot="carousel-content"], [class*="rail"], [class*="track"], .overflow-x-auto, .overflow-x-scroll, [role="tablist"]')) return false;
        return r.left < -2 || r.right > viewport + 2;
      }).slice(0, 6).map(el => ({ tag: el.tagName, class: String(el.className).slice(0, 150), text: el.textContent?.slice(0, 70) }));
      const nav = performance.getEntriesByType('navigation')[0];
      return { viewport, rootWidth, overflow, mainCount: document.querySelectorAll('main').length,
        heading: document.querySelector('main h1')?.textContent,
        ttfb: Math.round(nav.responseStart), domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
        ...window.__auditMetrics,
        resources: performance.getEntriesByType('resource').map(e => ({ name: e.name, bytes: e.transferSize, duration: Math.round(e.duration) })),
      };
    });
    const expected = failed.filter(r => r.status === 404 && /\/content\/(about|contact)\//.test(r.url));
    const unexpected = failed.filter(r => !expected.includes(r));
    const result = { path, width, status: response.status(), ...data, errors, failed: unexpected, unpublishedContent: expected,
      heavyModels: requests.filter(url => /\.(glb|hdr)(\?|$)/.test(url)),
      passed: response.ok() && data.rootWidth <= width + 2 && data.mainCount === 1 && !errors.length && !unexpected.length };
    results.push(result);
    console.log(JSON.stringify({ path, width, passed: result.passed, rootWidth: data.rootWidth, errors: errors.length, failed: unexpected.length, lcp: data.lcp, cls: data.cls, models: result.heavyModels.length }));
    if (!result.passed || (path === '/' && width === 390)) await page.screenshot({ path: `${out}/${mode}-${width}-${path.replaceAll('/', '-') || 'home'}.png`, fullPage: true });
  } catch (e) { results.push({ path, width, passed: false, error: e.message }); console.log('FAIL ' + path + ' ' + width + ' ' + e.message); }
  finally { page.off('pageerror', onError); page.off('response', onResponse); page.off('request', onRequest); await save(); }
}
async function instrument(context) {
  await context.addInitScript(() => {
    window.__auditMetrics = { lcp: 0, cls: 0, longTasksMs: 0, shifts: [] };
    for (const type of ['largest-contentful-paint', 'layout-shift', 'longtask']) {
      try { new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          if (type === 'largest-contentful-paint') window.__auditMetrics.lcp = Math.round(e.startTime);
          if (type === 'layout-shift' && !e.hadRecentInput) {
            window.__auditMetrics.cls += e.value;
            window.__auditMetrics.shifts.push({ value: e.value, sources: e.sources?.map(s => ({ tag: s.node?.tagName, class: String(s.node?.className).slice(0, 100), before: s.previousRect, after: s.currentRect })) });
          }
          if (type === 'longtask') window.__auditMetrics.longTasksMs += Math.round(e.duration);
        }
      }).observe({ type, buffered: true }); } catch {}
    }
  });
}
try {
  if (mode === 'hero') {
    for (const [width, configUnavailable] of [[320, false], [390, false], [768, false], [390, true]]) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 768, hasTouch: true });
      // Exercise the default 3D-capable hero separately from saved CMS banners.
      await context.route('**/operations/public/', async route => {
        if (configUnavailable) return route.fulfill({ status: 503, json: { detail: 'Isolated configuration failure' } });
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), banners: [] } });
      });
      const page = await context.newPage(), assets = [];
      page.on('request', r => { if (/\.(glb|hdr)(\?|$)/.test(r.url())) assets.push(r.url()); });
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      const hero = page.locator('[data-home-hero]'); await hero.waitFor();
      await page.waitForTimeout(2500);
      const box = await hero.boundingBox();
      await page.evaluate(y => scrollTo(0, y), box.y + box.height + 100);
      await page.waitForFunction(() => document.querySelector('[data-home-hero]')?.getAttribute('data-paused') === 'true');
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2);
      results.push({ width, configUnavailable, passed: !assets.length && fits, models: assets, pausedOffscreen: true });
      console.log(JSON.stringify(results.at(-1))); await save(); await context.close();
    }
  } else if (mode === 'interaction') {
    for (const width of [320, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 720 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.locator('[data-home-hero]').waitFor({ timeout: 60000 });
      await page.getByRole('button', { name: 'باز کردن منو', exact: true }).waitFor({ timeout: 60000 });
      try {
        await page.getByRole('button', { name: 'باز کردن منو', exact: true }).click();
        const menu = page.getByRole('dialog'); await menu.waitFor();
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2)) throw Error('Menu horizontal overflow');
        await menu.getByRole('button', { name: 'خرید خودرو', exact: true }).click();
        await menu.getByRole('button', { name: 'همه خودروها', exact: true }).click();
        await page.waitForURL('**/cars'); await menu.waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'فیلتر', exact: true }).click();
        await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'پشتیبانی و چت', exact: true }).click();
        await page.getByRole('button', { name: 'چت آنلاین', exact: true }).click();
        const chat = page.getByRole('dialog', { name: 'دستیار و پشتیبانی آزادگذر' }); await chat.waitFor();
        for (const height of [720, 460]) {
          await page.setViewportSize({ width, height });
          const box = await chat.boundingBox();
          if (box.x < 0 || box.x + box.width > width + 1 || box.y < 0 || box.y + box.height > height) throw Error('Chat does not fit viewport');
        }
        await chat.getByRole('button', { name: 'کوچک‌کردن پنجره پشتیبانی' }).click();
        await chat.waitFor({ state: 'hidden' });
        results.push({ width, passed: true, path: 'mobile navigation, filters and support at short viewport' });
      } catch (error) { results.push({ width, passed: false, error: error.message }); await page.screenshot({ path: `${out}/interaction-${width}.png` }); }
      await save(); await context.close();
    }
  } else if (mode === 'panels') {
    if (base !== 'http://localhost:3001' || api !== 'http://localhost:8001/api/v1') throw Error('Private audit only accepts the isolated test environment');
    const roles = {
      buyer: ['dashboard/buyer', '/notifications', '/messages', '/settings', '/complaints'],
      seller: ['dashboard/seller', '/listings', '/messages', '/settings'],
      gallery: ['dashboard/gallery', '/team', '/settings'],
      agency: ['dashboard/agency', '/settings'],
      expert: ['dashboard/expert', '/settings'],
      org: ['organization', '/cases', '/permits'],
      admin: ['dashboard/admin', '/users', '/listings', '/services', '/support', '/magazine', '/content', '/settings'],
      'smart-id': ['dashboard/smart-id', '/records', '/settings'],
      supervisor: ['organization', '/cases', '/permits'],
    };
    for (const [role, paths] of Object.entries(roles)) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }); await instrument(context);
      const login = await context.request.post(api + '/auth/login/password/', { data: { identifier: 'browser-audit-' + role, password: 'Browser-Fixture-2026!' } });
      if (!login.ok()) throw Error('Isolated login failed: ' + role);
      const data = await login.json();
      await context.addInitScript(tokens => { localStorage.setItem('azadgozar-access-token', tokens.access); localStorage.setItem('azadgozar-refresh-token', tokens.refresh); }, { access: data.access, refresh: data.refresh });
      const page = await context.newPage();
      for (const width of [390, 320, 768]) {
        await page.setViewportSize({ width, height: 844 });
        for (const path of paths) await audit(page, path === paths[0] ? '/' + path : '/' + paths[0] + path, width);
      }
      await context.close();
    }
  } else {
    const paths = ['/', '/cars', '/instant-sale', '/special-sale', '/auctions', '/brands', '/agencies', '/galleries', '/services', '/services/ownership-transfer', '/services/transportation', '/services/inspection', '/services/consultation', '/magazine', '/videos', '/faq', '/about', '/contact', '/pricing', '/smart-id', '/login', '/register', '/forgot-password', '/terms', '/privacy', '/compare', '/favorites'];
    for (const [kind, path] of [['articles', 'magazine'], ['videos', 'videos']]) {
      const response = await fetch(api + '/content/' + kind + '/?page_size=1');
      const item = (await response.json()).results?.[0];
      if (item) paths.push('/' + path + '/' + item.slug);
    }
    const cars = await fetch(api + '/catalog/listings/?page_size=1&summary=true');
    if (cars.ok) { const car = (await cars.json()).results?.[0]; if (car) paths.push('/cars/' + car.id); }
    for (const width of process.env.AUDIT_WIDTHS ? process.env.AUDIT_WIDTHS.split(',').map(Number) : mode === 'performance' ? [390, 1440] : [390, 320, 768, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: mode === 'performance' ? 'no-preference' : 'reduce', isMobile: width < 768, hasTouch: width < 768 });
      await instrument(context); const page = await context.newPage();
      for (const path of process.env.AUDIT_PATHS ? process.env.AUDIT_PATHS.split(',') : mode === 'performance' ? paths.filter(p => p === '/' || p === '/cars' || /^\/(magazine|videos|cars)\//.test(p)) : paths) await audit(page, path, width, path === '/' && mode !== 'performance');
      await context.close();
    }
  }
} finally { await save(); await browser.close(); }
if (results.some(r => !r.passed)) process.exitCode = 1;
