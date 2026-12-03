// Synthetic users only. No real account, permission, session or balance is changed.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = 'http://localhost:3002', root = '/api/v1/auth/admin/users/';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const labels = { buyer: 'خریدار', seller: 'فروشنده شخصی', gallery: 'نمایشگاه‌دار', agency: 'نمایندگی', expert: 'کارشناس خودرو', admin: 'مدیر سامانه', org: 'سازمانی', free_zone_supervisor: 'ناظر منطقه آزاد', smart_id_operator: 'اپراتور شناسنامه' };
const stamp = new Date().toISOString();
const people = new Map(Array.from({ length: 23 }, (_, index) => { const id = index + 1; return [id, { id, display_name: 'کاربر ' + id, role: 'buyer', role_label: labels.buyer, is_active: true, is_staff: false, is_phone_verified: true, phone_number: '+98912000' + String(id).padStart(4, '0'), date_joined: stamp, revision: 0 }]; }));
const actor = { id: 9000, username: 'synthetic-access-admin', display_name: 'مدیر آزمون', first_name: 'مدیر', last_name: 'آزمون', role: 'admin', is_staff: true, is_active: true, is_superuser: true, profile_completed_at: stamp, phone_number: '', business_access: null, date_joined: stamp, revision: 0 };
people.set(actor.id, { ...actor, role_label: labels.admin });
const results = [], errors = [], writes = [], reads = [];
let failAccess = false, failSave = false, forceStale = false, holdSave = false, holdAccess = false, releaseSave, releaseAccess;
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,PATCH,OPTIONS', 'cache-control': 'private, no-store' };
const reply = (route, json, status = 200) => route.fulfill({ json, status, headers: cors }).catch(() => {});
function metadata(user) { return { user: { ...user }, version: String(user.revision).padStart(64, '0'), can_manage: user.id !== actor.id, reason: user.id === actor.id ? 'نقش و وضعیت حساب خودتان از این بخش قابل تغییر نیست.' : '', roles: Object.entries(labels).map(([value, label]) => ({ value, label })) }; }
await context.addInitScript(actor => { localStorage.setItem('azadgozar-access-token', 'synthetic-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-refresh'); localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { isAuthenticated: true, currentUser: { id: actor.id, name: actor.display_name, role: 'admin', profileCompleted: true } } })); }, actor);
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  if (method === 'GET') reads.push(path);
  if (path.endsWith('/auth/me/')) return reply(route, actor);
  if (path.endsWith('/operations/public/')) return reply(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, banners: [], stats: {} });
  if (path === root) {
    let rows = [...people.values()].filter(user => (!url.searchParams.get('role') || user.role === url.searchParams.get('role')) && (!url.searchParams.get('active') || user.is_active === (url.searchParams.get('active') === 'true'))).sort((a, b) => b.id - a.id);
    const offset = Number(url.searchParams.get('cursor') || 0);
    return reply(route, { results: rows.slice(offset, offset + 20), next: offset + 20 < rows.length ? new URL('?cursor=' + (offset + 20), url).href : null, previous: offset ? new URL('?cursor=' + Math.max(0, offset - 20), url).href : null });
  }
  const match = path.match(/\/auth\/admin\/users\/(\d+)\/(access\/)?$/);
  if (match) {
    const user = people.get(Number(match[1]));
    if (!user) return reply(route, {}, 404);
    if (!match[2]) return reply(route, { ...user, business_profile: null, preferred_contact_method: 'both' });
    if (method === 'GET') {
      if (failAccess) { failAccess = false; return reply(route, { detail: 'خطای آزمایشی دریافت دسترسی' }, 503); }
      const value = metadata(user);
      if (holdAccess) { holdAccess = false; await new Promise(resolve => { releaseAccess = resolve; }); }
      return reply(route, value);
    }
    if (method === 'PATCH') {
      const body = request.postDataJSON(); writes.push(body);
      if (failSave) { failSave = false; return reply(route, { detail: 'خطای آزمایشی ذخیره دسترسی' }, 503); }
      if (forceStale) { forceStale = false; user.revision++; user.role = 'seller'; user.role_label = labels.seller; }
      if (body.version !== metadata(user).version) return reply(route, { detail: 'اطلاعات دسترسی تغییر کرده است.' }, 409);
      if (holdSave) { holdSave = false; await new Promise(resolve => { releaseSave = resolve; }); }
      Object.assign(user, { ...(body.role ? { role: body.role, role_label: labels[body.role], is_staff: body.role === 'admin' } : {}), ...(body.is_active !== undefined ? { is_active: body.is_active } : {}), revision: user.revision + 1 });
      return reply(route, metadata(user));
    }
  }
  assert.equal(method, 'GET', 'Unexpected real-operation-shaped request');
  return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
const dialog = () => page.getByRole('dialog', { name: 'اطلاعات کاربر', exact: true });
const form = () => dialog().getByRole('region', { name: 'مدیریت دسترسی کاربر', exact: true });
const role = () => form().getByLabel('نقش جدید کاربر', { exact: true });
const active = () => form().getByLabel('حساب کاربر فعال باشد', { exact: true });
async function open(id = 10) { await page.getByRole('button', { name: 'مشاهده اطلاعات ' + people.get(id).display_name, exact: true }).click(); await form().waitFor(); }
async function prepare() { await form().getByLabel('دلیل تغییر دسترسی', { exact: true }).fill('دلیل ثبت‌شده مدیر آزمون'); await form().getByRole('button', { name: 'بررسی تغییرات', exact: true }).click(); }
async function apply() { await prepare(); await form().getByRole('button', { name: 'تأیید و اعمال تغییرات', exact: true }).click(); await form().getByText('تغییرات ذخیره و نشست‌های قبلی کاربر باطل شدند.', { exact: true }).waitFor(); }
async function step(name, work) { await work(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await page.goto(base + '/dashboard/admin/users', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await step('access-read failure retries without hiding user details', async () => {
    failAccess = true; await open(); await form().getByRole('alert').waitFor();
    await form().getByRole('button', { name: 'دریافت وضعیت تازه', exact: true }).click(); await role().waitFor();
    assert.equal(await role().inputValue(), 'buyer'); assert.equal(writes.length, 0);
  });
  await step('role/status changes require confirmation and block closing or duplicate writes while saving', async () => {
    await role().selectOption('expert'); await active().uncheck(); await prepare(); assert.equal(writes.length, 0);
    holdSave = true; const started = page.waitForRequest(request => request.method() === 'PATCH' && request.url().includes('/access/'));
    await form().getByRole('button', { name: 'تأیید و اعمال تغییرات', exact: true }).click(); await started;
    assert(await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).isDisabled());
    await page.keyboard.press('Escape'); assert(await dialog().isVisible()); assert.equal(writes.length, 1);
    releaseSave(); await form().getByText('تغییرات ذخیره و نشست‌های قبلی کاربر باطل شدند.', { exact: true }).waitFor();
    assert.equal(people.get(10).role, 'expert'); assert.equal(people.get(10).is_active, false);
    await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click();
    const row = page.getByRole('button', { name: 'مشاهده اطلاعات کاربر 10', exact: true }).locator('xpath=ancestor::tr');
    await row.getByText('غیرفعال', { exact: true }).waitFor();
  });
  await step('reactivation and failed-save recovery keep the selected role', async () => {
    await open(); await role().waitFor(); await active().check(); failSave = true;
    await prepare(); await form().getByRole('button', { name: 'تأیید و اعمال تغییرات', exact: true }).click();
    await form().getByRole('alert').filter({ hasText: 'خطای آزمایشی ذخیره' }).waitFor();
    assert.equal(people.get(10).is_active, false); await apply(); assert.equal(people.get(10).is_active, true); assert.equal(people.get(10).role, 'expert');
  });
  await step('stale versions cannot overwrite another administrator and refresh brings new details', async () => {
    forceStale = true; await role().selectOption('org'); await prepare(); await form().getByRole('button', { name: 'تأیید و اعمال تغییرات', exact: true }).click();
    await form().getByRole('button', { name: 'دریافت وضعیت تازه', exact: true }).click(); await role().waitFor(); assert.equal(await role().inputValue(), 'seller');
    await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click();
  });
  await step('self management stays read-only', async () => {
    await open(actor.id); await form().getByText('نقش و وضعیت حساب خودتان از این بخش قابل تغییر نیست.', { exact: true }).waitFor(); assert.equal(await role().count(), 0);
    await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click();
  });
  await step('closing cancels an access read and a late response cannot overwrite another user', async () => {
    holdAccess = true; const started = page.waitForRequest(request => request.url().includes('/10/access/'));
    await open(); await started; const cancelled = page.waitForEvent('requestfailed', request => request.url().includes('/10/access/'));
    await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click(); await cancelled; releaseAccess();
    await open(11); await role().waitFor(); assert.equal(await role().inputValue(), 'buyer');
  });
  await step('mobile management fits the viewport and updates active filters without accumulating rows', async () => {
    await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click(); await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('فیلتر وضعیت', { exact: true }).selectOption('true'); await open(11); await role().waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await active().uncheck(); await apply(); await dialog().getByRole('button', { name: 'بستن اطلاعات کاربر', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'مشاهده اطلاعات کاربر 11', exact: true }).count(), 0);
    assert(await page.locator('tbody tr').count() <= 20);
    await page.screenshot({ path: 'artifacts/browser-audit/admin-user-access-mobile.png' });
  });
  assert.deepEqual(errors, []);
} catch (error) { await page.screenshot({ path: 'artifacts/browser-audit/admin-user-access-failure.png', fullPage: true }).catch(() => {}); throw error; }
finally { releaseAccess?.(); releaseSave?.(); await writeFile('artifacts/browser-audit/admin-user-access-results.json', JSON.stringify({ results, errors, writes, reads }, null, 2)); await browser.close(); }
