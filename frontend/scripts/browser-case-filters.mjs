// UI contract tests with synthetic API data; no real complaint or account is changed.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = 'http://localhost:3002', root = '/api/v1/operations/';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const applicants = { 1: { name: 'علی محمدی', username: 'case-ali', phone: '+989120001234' }, 2: { name: 'سارا احمدی', username: 'case-sara', phone: '+989350001234' } };
const stamp = new Date().toISOString(), records = new Map(Array.from({ length: 45 }, (_, index) => {
  const id = index + 1, status = id <= 21 ? 'new' : id <= 30 ? 'reviewing' : 'resolved', requester_id = id % 2 ? 1 : 2;
  return [id, { id, subject: id === 45 ? 'شکایت ویژه مدل دور' : id === 5 ? 'تأخیر تحویل خودرو' : `گزارش شماره ${id}`, description: `شرح واقعی پرونده آزمایشی ${id}`, status, response: status === 'resolved' ? `پاسخ قبلی ${id}` : '', requester_id, requester_name: applicants[requester_id].name, listing: null, created_at: stamp, updated_at: stamp }];
}));
const requests = [], writes = [], results = [], errors = [], contexts = [];
let failRead = false, holdRead = false, readStarted, releaseRead, nextId = 46;
const normalize = value => value.replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
async function reply(route, json, status = 200) { return route.fulfill({ status, json, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {}); }
async function client(role = 'admin', width = 1440) {
  const user = { id: role === 'buyer' ? 1 : role === 'org' ? 777792 : 777791, username: 'synthetic-case-' + role, display_name: 'کاربر آزمون شکایت', role, is_staff: role === 'admin', first_name: 'کاربر', last_name: 'آزمون', phone_number: '', profile_completed_at: stamp, business_access: null };
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }); contexts.push(context);
  await context.addInitScript(user => {
    localStorage.setItem('azadgozar-access-token', 'synthetic-case-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-case-refresh');
    localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: user.role, dashboardPage: user.role === 'admin' ? 'admin-dashboard' : user.role === 'org' ? 'org-panel' : 'buyer-dashboard', profileCompleted: true }, isAuthenticated: true } }));
  }, user);
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    requests.push({ role, path, query: url.search, method });
    if (path.endsWith('/auth/me/')) return reply(route, user);
    if (path.endsWith('/operations/public/')) return reply(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, banners: [], stats: {} });
    if (path.endsWith('/auth/dashboard/summary/')) return reply(route, { scope: 'platform', metrics: {}, user_growth: [], recent_admin_actions: [], business: null });
    if ([root + 'organization/', root + 'cases/'].includes(path) && method === 'GET') {
      if (failRead) { failRead = false; return reply(route, { detail: 'خطای آزمایشی دریافت شکایت‌ها' }, 503); }
      let rows = [...records.values()].filter(item => path.endsWith('/cases/') ? item.requester_id === user.id : true);
      const q = normalize(url.searchParams.get('q') || '').trim(), applicant = normalize(url.searchParams.get('requester') || '').trim(), status = url.searchParams.get('status');
      if (q) rows = rows.filter(item => q.split(/\s+/).every(term => item.subject.includes(term) || (/^\d+$/.test(term) && item.id === Number(term))));
      if (applicant) rows = rows.filter(item => {
        const person = applicants[item.requester_id];
        if (/^\d{1,8}$/.test(applicant)) return item.requester_id === Number(applicant);
        const normalizedPhone = applicant.startsWith('09') ? '98' + applicant.slice(1) : applicant.replace(/^\+|^00/, '');
        return `${person.name} ${person.username}`.toLowerCase().includes(applicant.toLowerCase()) || person.phone.includes(normalizedPhone);
      });
      if (status) rows = rows.filter(item => item.status === status);
      rows.sort((a, b) => b.id - a.id);
      const offset = (Number(url.searchParams.get('page') || 1) - 1) * 20;
      if (offset && offset >= rows.length) return reply(route, { detail: 'Invalid page.' }, 404);
      const payload = { count: rows.length, results: rows.slice(offset, offset + 20).map(item => ({ ...item })), next: offset + 20 < rows.length ? '?page=2' : null, previous: offset ? '?page=1' : null };
      if (holdRead) { holdRead = false; readStarted(); await new Promise(resolve => { releaseRead = resolve; }); }
      return reply(route, payload);
    }
    const match = path.match(/\/operations\/organization\/(\d+)\/$/);
    if (match && method === 'PATCH') {
      const body = request.postDataJSON(), item = records.get(Number(match[1])); writes.push({ role, path, body });
      Object.assign(item, body, { updated_at: new Date(Date.now() + writes.length * 1000).toISOString() }); return reply(route, body);
    }
    if (path === root + 'cases/' && method === 'POST') {
      const body = request.postDataJSON(), item = { id: nextId++, ...body, requester_id: user.id, requester_name: applicants[1].name, status: 'new', response: '', listing: null, created_at: stamp, updated_at: stamp };
      writes.push({ role, path, body }); records.set(item.id, item); return reply(route, item, 201);
    }
    return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
  });
  const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push({ role, message: error.message }));
  const panel = () => page.getByRole('region', { name: role === 'buyer' ? 'پیگیری شکایت‌های من' : 'رسیدگی به شکایت‌ها', exact: true });
  return { page, panel, row: id => panel().locator(`[data-case-id="${id}"]`), pager: () => panel().getByRole('navigation', { name: 'صفحه‌بندی پرونده‌ها', exact: true }), go: async () => {
    await page.goto(base + (role === 'org' ? '/organization/cases' : `/dashboard/${role}/complaints`), { waitUntil: 'domcontentloaded', timeout: 90000 }); await panel().waitFor();
  } };
}
let active;
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
async function rowCount(client, count) { await client.page.waitForFunction(({ label, count }) => document.querySelectorAll(`[aria-label="${label}"] [data-case-id]`).length === count, { label: 'رسیدگی به شکایت‌ها', count }); }
async function clear(client) { await client.panel().getByRole('button', { name: 'پاک کردن فیلترها', exact: true }).click(); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  const admin = await client(); active = admin;
  await step('admin uses bounded previous/next pages with replacement', async () => {
    await admin.go(); await admin.row(45).waitFor(); await rowCount(admin, 20);
    await admin.pager().getByRole('button', { name: 'بعدی', exact: true }).click(); await admin.row(25).waitFor(); await rowCount(admin, 20); assert.equal(await admin.row(45).count(), 0);
    await admin.pager().getByRole('button', { name: 'قبلی', exact: true }).click(); await admin.row(45).waitFor();
    assert.equal(requests.filter(item => item.role === 'admin' && item.path === root + 'cases/').length, 0);
  });
  await step('subject search finds a later page and resets pagination to page one', async () => {
    await admin.pager().getByRole('button', { name: 'بعدی', exact: true }).click(); await admin.row(25).waitFor();
    await admin.panel().getByLabel('جست‌وجوی موضوع یا کد پیگیری', { exact: true }).fill('تأخیر تحویل'); await admin.row(5).waitFor(); await rowCount(admin, 1);
    const request = requests.filter(item => item.path === root + 'organization/').at(-1), params = new URLSearchParams(request.query);
    assert.equal(params.get('q'), 'تأخیر تحویل'); assert.equal(params.get('page'), '1');
  });
  await step('applicant name and status combine on the server; empty results can be cleared', async () => {
    await clear(admin); await admin.row(45).waitFor();
    await admin.panel().getByLabel('جست‌وجوی متقاضی', { exact: true }).fill('علی محمدی');
    await admin.panel().getByLabel('وضعیت پرونده', { exact: true }).first().selectOption('new'); await admin.row(21).waitFor(); await rowCount(admin, 11);
    assert.equal(await admin.row(20).count(), 0);
    await admin.panel().getByLabel('جست‌وجوی موضوع یا کد پیگیری', { exact: true }).fill('مورد ناموجود');
    await admin.panel().getByText('پرونده‌ای با این فیلترها پیدا نشد.', { exact: true }).waitFor();
    await clear(admin); await admin.row(45).waitFor(); await rowCount(admin, 20);
  });
  await step('rapid search cancels the previous request and cannot show its late result', async () => {
    holdRead = true; const started = new Promise(resolve => { readStarted = resolve; });
    await admin.panel().getByLabel('جست‌وجوی موضوع یا کد پیگیری', { exact: true }).fill('گزارش'); await started;
    const aborted = admin.page.waitForEvent('requestfailed', request => request.url().includes('/operations/organization/'));
    await admin.panel().getByLabel('جست‌وجوی موضوع یا کد پیگیری', { exact: true }).fill('ویژه مدل'); await aborted;
    await admin.row(45).waitFor(); releaseRead(); await rowCount(admin, 1); assert.equal(await admin.row(44).count(), 0);
  });
  await step('read failures have retry and do not masquerade as an empty search', async () => {
    failRead = true; await admin.panel().getByRole('button', { name: 'تازه‌سازی پرونده‌ها', exact: true }).click();
    await admin.panel().getByRole('alert').filter({ hasText: 'خطای آزمایشی' }).waitFor(); assert.equal(await admin.panel().getByText('پرونده‌ای با این فیلترها پیدا نشد.', { exact: true }).count(), 0);
    await admin.panel().getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await admin.row(45).waitFor();
  });
  await step('reviewing the last filtered row returns to the preceding page and preserves the response', async () => {
    await clear(admin); await admin.row(45).waitFor(); await admin.panel().getByLabel('وضعیت پرونده', { exact: true }).first().selectOption('new'); await admin.row(21).waitFor();
    await admin.pager().getByRole('button', { name: 'بعدی', exact: true }).click(); await admin.row(1).waitFor();
    await admin.row(1).locator('summary').click(); await admin.row(1).getByLabel('وضعیت پرونده', { exact: true }).selectOption('resolved');
    await admin.row(1).getByLabel('نتیجه رسیدگی', { exact: true }).fill('پاسخ نهایی متقاضی در آزمون');
    await admin.row(1).getByRole('button', { name: 'ذخیره نتیجه', exact: true }).click(); await admin.row(21).waitFor(); await rowCount(admin, 20);
    assert.equal(records.get(1).response, 'پاسخ نهایی متقاضی در آزمون'); assert.equal(await admin.row(1).count(), 0);
    const last = requests.filter(item => item.path === root + 'organization/').at(-1); assert.equal(new URLSearchParams(last.query).get('page'), '1'); assert.equal(new URLSearchParams(last.query).get('status'), 'new');
  });
  await step('leaving complaints aborts the outstanding list request', async () => {
    holdRead = true; const started = new Promise(resolve => { readStarted = resolve; });
    await admin.panel().getByLabel('جست‌وجوی موضوع یا کد پیگیری', { exact: true }).fill('خروج'); await started;
    const aborted = admin.page.waitForEvent('requestfailed', request => request.url().includes('/operations/organization/'));
    await admin.page.getByRole('tab', { name: 'داشبورد', exact: true }).click(); await aborted; releaseRead(); assert.equal(await admin.panel().count(), 0);
  });
  await step('buyer mobile search stays private; creating under a nonmatching filter never inserts a wrong row', async () => {
    const buyer = await client('buyer', 390); active = buyer; await buyer.go(); await buyer.row(45).waitFor();
    assert.equal(await buyer.panel().getByLabel('جست‌وجوی متقاضی', { exact: true }).count(), 0);
    await buyer.panel().getByLabel('وضعیت پرونده', { exact: true }).selectOption('resolved'); await buyer.row(1).waitFor(); await buyer.row(1).getByText('پاسخ نهایی متقاضی در آزمون', { exact: true }).waitFor();
    await buyer.panel().getByLabel('موضوع', { exact: true }).fill('پرونده تازه مشتری'); await buyer.panel().getByLabel('شرح درخواست', { exact: true }).fill('شرح درخواست تازه در زمان فعال بودن فیلتر');
    await buyer.panel().getByRole('button', { name: 'ثبت گزارش', exact: true }).evaluate(button => { button.click(); button.click(); });
    await buyer.panel().getByRole('status').filter({ hasText: 'گزارش ثبت شد' }).waitFor(); await buyer.row(1).waitFor(); assert.equal(await buyer.row(46).count(), 0);
    assert.equal(writes.filter(item => item.role === 'buyer').length, 1);
    await clear(buyer); await buyer.row(46).waitFor(); assert.equal(await buyer.row(44).count(), 0);
    assert.equal(requests.filter(item => item.role === 'buyer' && item.path === root + 'organization/').length, 0);
    assert(await buyer.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await buyer.page.screenshot({ path: 'artifacts/browser-audit/case-filters-buyer-mobile.png', fullPage: true });
  });
  await step('organizational reviewers have the same filters and fit the mobile viewport', async () => {
    const org = await client('org', 390); active = org; await org.go(); await org.row(46).waitFor();
    await org.panel().getByLabel('جست‌وجوی متقاضی', { exact: true }).fill('سارا احمدی'); await org.panel().getByLabel('وضعیت پرونده', { exact: true }).first().selectOption('reviewing');
    await org.row(30).waitFor(); await rowCount(org, 5); assert.equal(await org.row(29).count(), 0);
    assert(await org.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await org.page.screenshot({ path: 'artifacts/browser-audit/case-filters-org-mobile.png', fullPage: true });
  });
  await step('admin mobile filters fit the viewport and keep the sidebar layout usable', async () => {
    active = admin; await admin.page.setViewportSize({ width: 390, height: 844 }); await admin.go(); await admin.row(46).waitFor();
    await admin.panel().getByLabel('جست‌وجوی موضوع یا کد پیگیری', { exact: true }).fill('تأخیر'); await admin.row(5).waitFor(); await rowCount(admin, 1);
    assert(await admin.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await admin.page.screenshot({ path: 'artifacts/browser-audit/case-filters-admin-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} catch (error) {
  await active?.page.screenshot({ path: 'artifacts/browser-audit/case-filters-failure.png', fullPage: true }).catch(() => {}); console.error(JSON.stringify(errors)); throw error;
} finally {
  releaseRead?.();
  await writeFile('artifacts/browser-audit/case-filters-results.json', JSON.stringify({ api: 'synthetic UI contract; real API verified separately on PostgreSQL', results, requests, writes, errors }, null, 2));
  await browser.close();
}
