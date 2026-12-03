// Synthetic authenticated browser APIs only. Never sends SMS or modifies real users.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = process.env.PHONE_CHANGE_BROWSER_BASE || 'http://localhost:3002', TARGET = '+989159876543';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const backendUser = (role, id = 777724) => ({ id, username: '+989121111111', phone_number: '+989121111111', role, role_label: role, display_name: 'کاربر آزمون', first_name: 'نام اولیه', last_name: 'آزمون', email: 'synthetic@example.test', is_phone_verified: true, profile_completed_at: new Date().toISOString(), referral_code: 'AZ-PHONE000', referral_credit: 151, referral_earnings: 222, province: '', city: '', address: '', preferred_contact_method: 'both', business_name: '', business_phone: '', business_description: '', business_access: null, profile_photo: null, business_logo: null, business_cover: null });
async function scenario(name, role, width, run) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  let user = backendUser(role), record, holdKind = '', held, release;
  const calls = [], flags = { occupied: false, failNew: false, loseCurrent: false }, counters = { profilePatch: 0, starts: 0, final: 0, currentSend: 0, newSend: 0 };
  const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
  const stamp = seconds => new Date(Date.now() + seconds * 1000).toISOString();
  async function hold(kind) { if (holdKind === kind) { holdKind = ''; held.resolve(); await new Promise(done => { release = done; }); } }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const reply = (json, status = 200) => route.fulfill({ json, status, headers: cors }).catch(() => {});
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = method === 'GET' ? null : request.postDataJSON();
    calls.push({ path: url.pathname, method, body });
    if (url.pathname.endsWith('/auth/me/')) {
      if (method === 'PATCH') { counters.profilePatch++; Object.assign(user, body); }
      return reply(user);
    }
    if (url.pathname.endsWith('/auth/token/refresh/')) return reply({ access: 'synthetic-access-refreshed' });
    if (url.pathname.endsWith('/auth/roles/')) return reply({ roles: [] });
    if (/\/auctions\/profiles\/[0-9]+\/$/.test(url.pathname)) return reply({ id: user.id, name: user.display_name, purchases: 0, sales: 0 });
    if (url.pathname.endsWith('/auth/phone-change/')) {
      counters.starts++;
      if (flags.occupied) return reply({ phone_number: ['این شماره برای حساب دیگری ثبت شده است.'] }, 400);
      record = { id: 'fe73dd1e-6410-497e-9e54-7f5bb3441274', stage: user.phone_number ? 'current' : 'new', old_phone: user.phone_number || '', new_phone: body.phone_number, expires_at: stamp(600), otp_expires_at: null, resend_at: null };
      return reply(record, 201);
    }
    if (url.pathname.includes('/auth/phone-change/')) {
      if (method === 'GET') return reply(record);
      if (method === 'DELETE') { record.stage = 'cancelled'; return route.fulfill({ status: 204, headers: cors }); }
      if (url.pathname.endsWith('/send-otp/')) {
        counters[body.stage + 'Send']++;
        if (body.stage === 'new' && flags.failNew) { flags.failNew = false; return reply({ detail: 'سرویس ارسال کد موقتاً در دسترس نیست. دوباره تلاش کنید.' }, 503); }
        record.otp_expires_at = stamp(120); record.resend_at = stamp(3);
        const result = { ...record }; await hold('send'); return reply(result, 202);
      }
      if (url.pathname.endsWith('/verify-otp/')) {
        if (body.stage !== record.stage) return reply({ detail: 'مرحله تغییر کرده است.' }, 409);
        if (body.otp !== (body.stage === 'current' ? '123456' : '654321')) return reply({ otp: ['OTP is incorrect.'] }, 400);
        if (body.stage === 'current') {
          record.stage = 'new'; record.otp_expires_at = null; record.resend_at = null;
          if (flags.loseCurrent) { flags.loseCurrent = false; return route.abort('failed'); }
          return reply(record);
        }
        counters.final++; user = { ...user, username: record.new_phone, phone_number: record.new_phone }; record.stage = 'complete';
        const result = { ...record, authentication: { access: 'synthetic-new-phone-access', refresh: 'synthetic-new-phone-refresh', user: { ...user } } };
        await hold('final'); return reply(result);
      }
    }
    if (url.pathname.endsWith('/operations/public/')) return reply({ settings: { site_name: 'آزادگذر', newsletter_enabled: false }, banners: [], stats: {} });
    if (url.pathname.endsWith('/operations/organization/summary/')) return reply({ cases: user.phone_number === TARGET ? 17 : 1, open_cases: 0, active_listings: 0, verified_businesses: 0 });
    if (method !== 'GET') return reply({ detail: 'Unexpected synthetic write' }, 405);
    return reply({ results: [], count: 0, next: null, previous: null, unread_count: 0 });
  });
  await context.addInitScript(user => {
    localStorage.setItem('azadgozar-access-token', 'synthetic-phone-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-phone-refresh');
    localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { isAuthenticated: true, currentUser: { id: user.id, name: user.display_name, role: user.role, dashboardPage: user.role === 'org' ? 'org-panel' : 'buyer-dashboard', phoneNumber: user.phone_number, profileCompleted: true } } }));
  }, user);
  const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push({ scenario: name, message: error.message }));
  const url = role === 'org' ? '/organization/settings' : '/dashboard/buyer/settings';
  const start = async () => {
    await page.getByRole('button', { name: 'تغییر شماره موبایل', exact: true }).click();
    await page.getByLabel('شماره موبایل جدید', { exact: true }).fill('۰۹۱۵۹۸۷۶۵۴۳');
    await page.getByRole('button', { name: 'ارسال کد تأیید', exact: true }).click();
    await page.getByLabel('کد تأیید شماره فعلی', { exact: true }).waitFor();
  };
  const currentCode = () => page.getByLabel('کد تأیید شماره فعلی', { exact: true });
  const newCode = () => page.getByLabel('کد تأیید شماره جدید', { exact: true });
  const toNew = async () => { await currentCode().fill('۱۲۳۴۵۶'); await page.getByRole('button', { name: 'تأیید شماره فعلی', exact: true }).click(); await newCode().waitFor(); };
  const env = { page, flags, calls, counters, start, currentCode, newCode, toNew,
    holdNext(kind) { holdKind = kind; held = defer(); return held.promise; }, release() { release?.(); },
    expire(kind) { if (kind === 'request') { record.expires_at = stamp(-1); record.stage = 'expired'; } else record.otp_expires_at = stamp(-1); },
    async switchAccount() {
      user = { ...backendUser('buyer', 777725), username: 'second-synthetic', phone_number: '+989158888889' };
      await page.evaluate(() => { localStorage.setItem('azadgozar-access-token', 'second-access'); localStorage.setItem('azadgozar-refresh-token', 'second-refresh'); window.dispatchEvent(new StorageEvent('storage', { key: 'azadgozar-refresh-token', storageArea: localStorage })); });
    },
  };
  try {
    await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.locator('#profile-phone').waitFor();
    await run(env);
    assert.equal(counters.profilePatch, 0, 'Phone dialog must never submit the parent profile form');
    results.push({ name, passed: true, viewport: width, counters, phoneCalls: calls.filter(call => call.path.includes('/phone-change/')).length }); console.log('PASS ' + name);
  } catch (error) {
    await page.screenshot({ path: 'artifacts/browser-audit/phone-change-failure.png', fullPage: true }).catch(() => {});
    console.error(JSON.stringify({ scenario: name, url: page.url(), errors, counters })); throw error;
  } finally { release?.(); await context.close(); }
}

try {
  await scenario('desktop: both codes, wrong-code retry, cooldown, delivery failure, draft retention and one atomic session renewal', 'buyer', 1440, async env => {
    const { page } = env; await page.locator('#profile-first-name').fill('پیش‌نویس ذخیره‌نشده');
    await env.start();
    assert(await page.getByRole('button', { name: /ارسال دوباره تا/ }).isDisabled());
    await env.currentCode().fill('000000'); await page.getByRole('button', { name: 'تأیید شماره فعلی', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'کد تأیید نادرست است.' }).waitFor();
    assert.equal(await page.locator('#profile-phone').inputValue(), '+989121111111');
    await page.getByRole('button', { name: 'ارسال کد جدید', exact: true }).waitFor();
    await page.getByRole('button', { name: 'ارسال کد جدید', exact: true }).click();
    env.flags.failNew = true;
    await env.currentCode().fill('123456'); await page.getByRole('button', { name: 'تأیید شماره فعلی', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'سرویس ارسال کد' }).waitFor();
    assert.equal(await page.locator('#profile-phone').inputValue(), '+989121111111');
    assert.equal(await page.evaluate(() => localStorage.getItem('azadgozar-refresh-token')), 'synthetic-phone-refresh');
    await page.getByRole('button', { name: 'ارسال کد جدید', exact: true }).click(); await env.newCode().waitFor();
    await env.newCode().fill('000000'); await page.getByRole('button', { name: 'ثبت شماره جدید', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'کد تأیید نادرست است.' }).waitFor();
    await env.newCode().fill('۶۵۴۳۲۱');
    await page.getByRole('dialog').locator('form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => document.querySelector('#profile-phone')?.value === '+989159876543');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('dialog').count(), 0); assert.equal(env.counters.final, 1);
    assert.equal(await page.locator('#profile-first-name').inputValue(), 'پیش‌نویس ذخیره‌نشده');
    assert.equal(await page.evaluate(() => localStorage.getItem('azadgozar-refresh-token')), 'synthetic-new-phone-refresh');
  });
  await scenario('mobile organization: phone setting is reachable and dashboard requests keep working with the new session', 'org', 390, async env => {
    await env.start(); await env.toNew();
    assert(await env.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await env.page.screenshot({ path: 'artifacts/browser-audit/phone-change-mobile.png' });
    await env.newCode().fill('654321'); await env.page.getByRole('button', { name: 'ثبت شماره جدید', exact: true }).click();
    await env.page.waitForFunction(() => document.querySelector('#profile-phone')?.value === '+989159876543');
    await env.page.evaluate(() => { history.pushState({ ...history.state }, '', '/organization'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await env.page.getByText('کل پرونده‌ها', { exact: true }).waitFor();
    await env.page.getByText('کل پرونده‌ها', { exact: true }).locator('..').locator('strong').filter({ hasText: '۱۷' }).waitFor();
  });
  await scenario('invalid and occupied numbers never send a code or change the current number', 'buyer', 1440, async env => {
    const { page } = env; await page.getByRole('button', { name: 'تغییر شماره موبایل', exact: true }).click();
    await page.getByLabel('شماره موبایل جدید', { exact: true }).fill('09123'); await page.getByRole('button', { name: 'ارسال کد تأیید', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'شماره موبایل معتبر' }).waitFor(); assert.equal(env.counters.starts, 0);
    env.flags.occupied = true; await page.getByLabel('شماره موبایل جدید', { exact: true }).fill('09159876543'); await page.getByRole('button', { name: 'ارسال کد تأیید', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'حساب دیگری' }).waitFor(); assert.equal(env.counters.currentSend, 0); assert.equal(env.counters.newSend, 0);
    assert.equal(await page.locator('#profile-phone').inputValue(), '+989121111111');
  });
  await scenario('lost current-code response recovers the new stage; expired codes and requests require restart without a phone write', 'buyer', 390, async env => {
    await env.start(); env.flags.loseCurrent = true;
    await env.currentCode().fill('123456'); await env.page.getByRole('button', { name: 'تأیید شماره فعلی', exact: true }).click();
    await env.page.getByText('تأیید شماره جدید', { exact: true }).waitFor();
    await env.page.getByRole('button', { name: 'ارسال کد جدید', exact: true }).click(); await env.newCode().waitFor();
    env.expire('code'); await env.page.getByRole('button', { name: 'بررسی وضعیت', exact: true }).click();
    await env.page.getByText('برای این مرحله کد جدید دریافت کنید.', { exact: true }).waitFor();
    env.expire('request'); await env.page.getByRole('button', { name: 'بررسی وضعیت', exact: true }).click();
    await env.page.getByRole('button', { name: 'شروع دوباره', exact: true }).waitFor();
    assert.equal(await env.page.locator('#profile-phone').inputValue(), '+989121111111');
    assert.equal(env.counters.final, 0);
  });
  await scenario('closing a pending send cancels the request and ignores late responses and OTP state is never persisted', 'buyer', 1440, async env => {
    await env.start(); await env.page.getByRole('button', { name: 'ارسال کد جدید', exact: true }).waitFor();
    const held = env.holdNext('send'); await env.page.getByRole('button', { name: 'ارسال کد جدید', exact: true }).click(); await held;
    await env.page.getByRole('button', { name: 'بستن', exact: true }).click(); env.release();
    await env.page.getByRole('button', { name: 'تغییر شماره موبایل', exact: true }).click();
    await env.page.getByLabel('شماره موبایل جدید', { exact: true }).waitFor();
    assert.equal(await env.page.getByLabel('شماره موبایل جدید', { exact: true }).inputValue(), '');
    assert.equal(await env.page.locator('#phone-change-code').count(), 0);
    assert.equal(await env.page.evaluate(() => Object.values(localStorage).some(value => value.includes('fe73dd1e-6410-497e-9e54-7f5bb3441274'))), false);
    assert.equal(env.counters.final, 0);
  });
  await scenario('a delayed final response cannot replace credentials or the profile of a newly selected account', 'buyer', 1440, async env => {
    await env.start(); await env.toNew(); const held = env.holdNext('final');
    await env.newCode().fill('654321'); await env.page.getByRole('button', { name: 'ثبت شماره جدید', exact: true }).click(); await held;
    await env.switchAccount(); env.release();
    await env.page.waitForFunction(() => document.querySelector('#profile-phone')?.value === '+989158888889');
    assert.equal(await env.page.evaluate(() => localStorage.getItem('azadgozar-refresh-token')), 'second-refresh');
    assert.equal(await env.page.evaluate(() => JSON.parse(localStorage.getItem('azadgozar-auth')).state.currentUser.id), 777725);
  });
  assert.deepEqual(errors, []);
} finally { await writeFile('artifacts/browser-audit/phone-change-results.json', JSON.stringify({ scope: 'Synthetic browser APIs; no real SMS, login or user writes', results, errors }, null, 2)); await browser.close(); }
