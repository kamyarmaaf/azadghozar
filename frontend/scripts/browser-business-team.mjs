import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/business-team-browser.json', 'utf8'));
assert.ok(fixture.prefix.startsWith('team-browser-'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const base = 'http://localhost:3002'; const results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  for (const kind of ['gallery', 'agency']) {
    const auth = fixture[kind];
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.route('http://localhost:8000/**', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' } });
      await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
    });
    await context.addInitScript(({ auth, kind }) => {
      localStorage.setItem('azadgozar-access-token', auth.access); localStorage.setItem('azadgozar-refresh-token', auth.refresh);
      localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: auth.id, name: 'آزمون تیم', role: kind, dashboardPage: kind+'-dashboard', avatar: 'آ' } }, version: 0 }));
    }, { auth, kind });
    const page = await context.newPage(); page.setDefaultTimeout(60_000); page.on('pageerror', e => errors.push(e.message));
    const panel = page.getByRole('region', { name: 'مدیریت اعضای تیم', exact: true });
    const rowButtons = () => panel.getByRole('button', { name: /^ویرایش دسترسی/ });
    const search = () => panel.getByRole('textbox', { name: 'جست‌وجوی اعضای تیم', exact: true });
    const memberResponse = () => page.waitForResponse(r => r.url().includes('/businesses/me/members/?') && r.request().method() === 'GET');
    async function step(name, action) {
      try { await action(); results.push({ kind, name, passed: true }); console.log('PASS '+kind+': '+name); }
      catch (error) { results.push({ kind, name, passed: false, error: error.message }); await page.screenshot({ path: `artifacts/browser-audit/team-${kind}-failure.png`, fullPage: true }); console.error((await panel.innerText({ timeout: 3000 }).catch(() => page.locator('body').innerText())).slice(-3000)); throw error; }
      finally { await writeFile('artifacts/browser-audit/business-team-results.json', JSON.stringify({ results, errors }, null, 2)); }
    }
    try {
      await step('bounded next/previous pages and server search across all members', async () => {
        await page.goto(base+`/dashboard/${kind}/team`, { waitUntil: 'domcontentloaded' });
        await rowButtons().first().waitFor(); assert.equal(await rowButtons().count(), 20);
        let waiting = memberResponse(); await panel.getByRole('button', { name: 'بعدی', exact: true }).click(); await waiting;
        await rowButtons().first().waitFor(); assert.equal(await rowButtons().count(), 5);
        waiting = memberResponse(); await panel.getByRole('button', { name: 'قبلی', exact: true }).click(); await waiting;
        await rowButtons().first().waitFor(); assert.equal(await rowButtons().count(), 20);
        waiting = memberResponse(); await search().fill(auth.members[0].phone.replace('+98', '0')); await waiting;
        await panel.getByRole('button', { name: 'ویرایش دسترسی '+auth.members[0].name, exact: true }).waitFor();
        assert.equal(await rowButtons().count(), 1);
        assert.ok(!(await panel.innerText()).includes(fixture[kind === 'gallery' ? 'agency' : 'gallery'].members[0].name));
      });
      await step('editing, deleting a filtered member and adding never grows the page', async () => {
        await rowButtons().first().click();
        const dialog = page.getByRole('dialog', { name: 'ویرایش دسترسی عضو' });
        await dialog.getByRole('checkbox', { name: 'عضویت فعال', exact: true }).uncheck();
        let waiting = memberResponse(); await dialog.getByRole('button', { name: 'ذخیره دسترسی', exact: true }).click(); await waiting;
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await panel.getByText('کارشناس فروش · غیرفعال', { exact: true }).waitFor();
        await panel.getByRole('button', { name: 'حذف دسترسی '+auth.members[0].name, exact: true }).click();
        waiting = memberResponse(); await page.getByRole('dialog').getByRole('button', { name: 'حذف دسترسی', exact: true }).click(); await waiting;
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await panel.getByText('عضوی مطابق جست‌وجو پیدا نشد.', { exact: true }).waitFor();
        waiting = memberResponse(); await search().fill(''); await waiting;
        await rowButtons().first().waitFor(); assert.equal(await rowButtons().count(), 20);
        await panel.getByLabel('شماره موبایل کاربر', { exact: true }).fill(auth.extra_phone);
        waiting = memberResponse(); await panel.getByRole('button', { name: 'افزودن', exact: true }).click(); await waiting;
        await rowButtons().first().waitFor(); assert.equal(await rowButtons().count(), 20);
      });
      await step('mobile layout and cancelling a read on leaving', async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
        await page.screenshot({ path: `artifacts/browser-audit/team-${kind}-mobile.png`, fullPage: true });
        let started; const start = new Promise(resolve => { started = resolve; });
        let release; const gate = new Promise(resolve => { release = resolve; });
        await context.route('http://localhost:8000/api/v1/businesses/me/members/**', async route => {
          if (route.request().method() !== 'GET') return route.fallback();
          started(); await gate;
          await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') }).catch(() => {});
        });
        const requestFailed = page.waitForEvent('requestfailed', r => r.url().includes('/businesses/me/members/'));
        requestFailed.catch(() => {}); // Still awaited below; avoid an early unhandled timeout.
        await panel.getByRole('button', { name: 'تازه‌سازی', exact: true }).click(); await start;
        try {
          await page.getByRole('button', { name: 'صفحه اصلی آزادگذر', exact: true }).first().click();
          await panel.waitFor({ state: 'detached' });
          await requestFailed;
        } finally { release(); }
      });
    } finally { await context.close(); }
  }
  assert.deepEqual(errors, []);
} finally { await writeFile('artifacts/browser-audit/business-team-results.json', JSON.stringify({ results, errors }, null, 2)); await browser.close(); }
