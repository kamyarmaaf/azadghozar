// All API calls are intercepted; no real SMS, login, exports or user writes.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = process.env.PRIVACY_BROWSER_BASE || 'http://localhost:3002';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const results = [], errors = [], records = [], calls = [];
let serial = 0, failSend = false, loseVerify = false, failList = false, holdDetail, releaseDetail;
const stamp = seconds => new Date(Date.now() + seconds * 1000).toISOString();
const labels = { verifying: 'منتظر تأیید شماره', pending: 'ثبت‌شده', reviewing: 'در حال بررسی', approved: 'تأیید درخواست؛ منتظر اجرای حذف', rejected: 'ردشده', cancelled: 'لغوشده', ready: 'آماده دریافت', expired: 'منقضی‌شده' };
function record(kind, overrides = {}) {
  const id = `abcdabcd-1234-4321-9876-${String(++serial).padStart(12, '0')}`;
  return { id, tracking_code: 'PR-' + id, kind, status: 'verifying', status_label: labels.verifying, reason: '', reply: '', created_at: stamp(-1), updated_at: stamp(0), expires_at: stamp(600), verified_at: null, downloaded_at: null, otp_expires_at: null, resend_at: null, events: [], user: { id: 777725, name: 'خریدار آزمون', phone: '+989121111111', active: true }, ...overrides };
}
function change(item, status) { item.status = status; item.status_label = labels[status]; item.updated_at = stamp(++serial); item.events.push({ status, message: item.reply || 'ثبت وضعیت', created_at: stamp(0) }); }
async function open(role = 'buyer', width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true, reducedMotion: 'reduce' });
  const user = { id: role === 'admin' ? 777726 : 777725, role, username: 'synthetic', phone_number: '+989121111111', display_name: 'خریدار آزمون', first_name: 'خریدار', last_name: 'آزمون', email: 'test@example.test', is_staff: role === 'admin', is_phone_verified: true, profile_completed_at: stamp(-1), business_access: null, preferred_contact_method: 'both' };
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const headers = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
    const send = (json, status = 200) => route.fulfill({ json, status, headers }).catch(() => {});
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = method === 'GET' ? null : request.postDataJSON();
    calls.push({ path: url.pathname, query: url.search, method, body, role });
    if (url.pathname.endsWith('/auth/me/')) return send(user);
    if (url.pathname.endsWith('/auth/token/refresh/')) return send({ access: 'synthetic-refresh-access' });
    if (url.pathname.includes('/auth/privacy/requests/') || url.pathname.includes('/auth/admin/privacy/requests/')) {
      const admin = url.pathname.includes('/admin/');
      const match = url.pathname.match(/requests\/([^/]+)\/(.*)$/);
      if (!match) {
        if (method === 'POST') {
          let item = records.find(row => row.key === body.client_request_id);
          if (!item) { item = record(body.kind, { key: body.client_request_id, reason: body.reason }); records.unshift(item); }
          return send(item, 201);
        }
        if (failList) { failList = false; return send({ detail: 'خطای آزمایشی فهرست' }, 503); }
        let rows = records.filter(row => !admin || row.kind === 'deletion' && row.verified_at);
        if (url.searchParams.get('q')) rows = rows.filter(row => row.reason.includes(url.searchParams.get('q')) || row.tracking_code.includes(url.searchParams.get('q')));
        if (url.searchParams.get('status')) rows = rows.filter(row => row.status === url.searchParams.get('status'));
        const page = Number(url.searchParams.get('page') || 1), count = rows.length;
        return send({ results: rows.slice((page - 1) * 10, page * 10), count, next: page * 10 < count ? 'next' : null, previous: page > 1 ? 'previous' : null });
      }
      const item = records.find(row => row.id === match[1]); if (!item) return send({}, 404);
      if (match[2] === 'send-otp/') {
        if (failSend) { failSend = false; return send({ detail: 'ارسال پیامک موقتاً ممکن نیست' }, 503); }
        item.otp_expires_at = stamp(120); item.resend_at = stamp(1); return send(item, 202);
      }
      if (match[2] === 'verify-otp/') {
        if (body.otp !== '123456') return send({ otp: 'OTP is incorrect.' }, 400);
        item.verified_at = stamp(0); item.expires_at = item.kind === 'export' ? stamp(900) : null; change(item, item.kind === 'export' ? 'ready' : 'pending');
        if (loseVerify) { loseVerify = false; return route.abort('failed'); }
        return send(item);
      }
      if (match[2] === 'download/') {
        item.downloaded_at = stamp(0);
        return route.fulfill({ body: JSON.stringify({ schema_version: 1, profile: { id: user.id }, scope: 'Synthetic export' }), headers: { ...headers, 'content-type': 'application/json', 'content-disposition': 'attachment; filename="synthetic.json"' } });
      }
      if (method === 'DELETE') { change(item, 'cancelled'); return send(item); }
      if (method === 'PATCH') {
        if (body.expected_updated_at !== item.updated_at) return send({ detail: 'وضعیت درخواست تغییر کرده است' }, 409);
        item.reply = body.reply; change(item, body.status); return send(item);
      }
      if (holdDetail) { holdDetail(); holdDetail = null; await new Promise(resolve => { releaseDetail = resolve; }); }
      return send({ ...item, review_checks: admin ? { wallet: [{ initial_credit: 20000000, sandbox_credit: 0 }], held_deposits: 1, pending_topups: 0, open_services: 1, business_owner: false } : undefined });
    }
    if (/\/auctions\/profiles\/\d+\/$/.test(url.pathname)) return send({ id: user.id, name: user.display_name, purchases: 0, sales: 0 });
    if (url.pathname.endsWith('/operations/public/')) return send({ settings: { site_name: 'آزادگذر', newsletter_enabled: false }, banners: [], stats: {} });
    if (url.pathname.endsWith('/auth/roles/')) return send({ roles: [] });
    if (method !== 'GET') return send({ detail: 'Unexpected real write' }, 405);
    return send({ results: [], next: null, previous: null, count: 0, unread_count: 0 });
  });
  await context.addInitScript(user => {
    localStorage.setItem('azadgozar-access-token', 'synthetic-privacy-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-privacy-refresh');
    localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { isAuthenticated: true, currentUser: { id: user.id, role: user.role, name: user.display_name, phoneNumber: user.phone_number, profileCompleted: true } } }));
  }, user);
  const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + (role === 'admin' ? '/dashboard/admin/privacy-requests' : '/dashboard/buyer/settings'), { waitUntil: 'domcontentloaded', timeout: 90000 });
  const region = page.getByRole('region', { name: role === 'admin' ? 'درخواست‌های حریم خصوصی' : 'حریم خصوصی و اطلاعات حساب', exact: true }); await region.waitFor();
  return { page, region, context, close: () => context.close() };
}
async function step(name, run) { try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { results.push({ name, passed: false, error: error.message }); throw error; } }
async function begin(env, kind = 'export') {
  await env.region.getByRole('button', { name: kind === 'export' ? 'دریافت اطلاعات شخصی' : 'درخواست حذف حساب', exact: true }).click();
  const dialog = env.page.getByRole('dialog'); await dialog.getByRole('checkbox').check();
  if (kind === 'deletion') await dialog.getByLabel('دلیل درخواست (اختیاری)').fill('درخواست آزمایشی حذف');
  await dialog.getByRole('button', { name: 'ارسال کد تأیید', exact: true }).click();
  await dialog.getByLabel('کد پیامکی شماره حساب').waitFor(); return dialog;
}
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await step('buyer desktop: OTP, failed send retry, wrong code, private JSON download and unchanged unsaved profile', async () => {
    records.length = 0; const env = await open();
    try {
      await env.page.locator('#profile-first-name').fill('پیش‌نویس شخصی'); failSend = true;
      const dialog = await begin(env); await dialog.getByRole('alert').filter({ hasText: 'ارسال پیامک' }).waitFor();
      await dialog.getByRole('button', { name: 'ارسال کد جدید', exact: true }).click();
      await dialog.getByLabel('کد پیامکی شماره حساب').fill('000000'); await dialog.getByRole('button', { name: 'تأیید و ثبت درخواست', exact: true }).click();
      await dialog.getByRole('alert').filter({ hasText: 'کد تأیید نادرست' }).waitFor();
      await dialog.getByLabel('کد پیامکی شماره حساب').fill('۱۲۳۴۵۶'); await dialog.getByRole('button', { name: 'تأیید و ثبت درخواست', exact: true }).click();
      const download = env.page.waitForEvent('download'); await dialog.getByRole('button', { name: 'دانلود فایل JSON', exact: true }).click();
      assert((await download).suggestedFilename().startsWith('azadgozar-personal-'));
      await dialog.getByRole('button', { name: 'بستن', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
      assert.equal(await env.page.locator('#profile-first-name').inputValue(), 'پیش‌نویس شخصی');
      assert(!calls.some(row => row.method === 'PATCH' && row.path.endsWith('/auth/me/')));
      assert(!await env.page.evaluate(() => Object.values(localStorage).some(value => value.includes('PR-abcdabcd'))));
    } finally { await env.close(); }
  });
  await step('mobile deletion tracking, administrator review and reply, user cancellation; no account deletion', async () => {
    records.length = 0; const buyer = await open('buyer', 390); let admin;
    try {
      const dialog = await begin(buyer, 'deletion'); await dialog.getByLabel('کد پیامکی شماره حساب').fill('123456'); await dialog.getByRole('button', { name: 'تأیید و ثبت درخواست', exact: true }).click();
      await dialog.getByText('ثبت‌شده', { exact: false }).first().waitFor();
      assert(await buyer.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await buyer.page.screenshot({ path: 'artifacts/browser-audit/privacy-mobile.png' });
      await dialog.getByRole('button', { name: 'بستن', exact: true }).click();
      admin = await open('admin', 1440); await admin.region.locator('button').filter({ hasText: 'مشاهده و رسیدگی' }).first().click();
      const review = admin.page.getByRole('dialog'); await review.getByText('موارد لازم برای بررسی پیش از اجرای حذف', { exact: true }).waitFor();
      await review.getByLabel('نتیجه بررسی').selectOption('approved'); await review.getByLabel('پاسخ قابل مشاهده برای کاربر').fill('لطفاً ابتدا تعهدات مزایده را تسویه کنید.'); await review.getByRole('button', { name: 'ثبت پاسخ', exact: true }).click();
      await review.getByText('تأیید درخواست؛ منتظر اجرای حذف', { exact: false }).first().waitFor();
      await buyer.region.getByRole('button', { name: 'به‌روزرسانی درخواست‌ها', exact: true }).click();
      await buyer.region.locator('button').filter({ hasText: 'جزئیات و پیگیری' }).first().click();
      await buyer.page.getByRole('dialog').getByText('پاسخ پشتیبانی:', { exact: false }).waitFor();
      await buyer.page.getByRole('dialog').getByRole('button', { name: 'لغو درخواست', exact: true }).click();
      await buyer.page.getByRole('dialog').getByText('لغوشده', { exact: false }).first().waitFor();
      assert.equal(records[0].status, 'cancelled');
    } finally { await admin?.close(); await buyer.close(); }
  });
  await step('admin mobile: bounded previous/next, server search across pages, status reset and failure retry', async () => {
    records.length = 0; for (let i = 0; i < 23; i++) records.push(record('deletion', { status: 'pending', status_label: labels.pending, verified_at: stamp(-5), reason: i === 22 ? 'needle' : 'ordinary' }));
    const env = await open('admin', 390);
    try {
      const rows = () => env.region.locator('button').filter({ hasText: 'مشاهده و رسیدگی' }); await rows().nth(9).waitFor(); assert.equal(await rows().count(), 10);
      await env.region.getByRole('button', { name: 'بعدی', exact: true }).click(); await env.region.getByText('صفحه ۲', { exact: true }).waitFor(); await env.region.getByText(records[10].tracking_code, { exact: true }).waitFor(); assert.equal(await rows().count(), 10);
      await env.region.getByRole('textbox', { name: 'جست‌وجوی درخواست‌های حذف' }).fill('needle'); await env.region.getByText('صفحه ۱', { exact: true }).waitFor(); await env.region.getByText(records[22].tracking_code, { exact: true }).waitFor(); assert.equal(await rows().count(), 1);
      await env.region.getByRole('combobox', { name: 'وضعیت درخواست حذف' }).selectOption('rejected'); await env.region.getByText('درخواستی با این فیلترها پیدا نشد.', { exact: true }).waitFor();
      failList = true; await env.region.getByRole('button', { name: 'به‌روزرسانی', exact: true }).click(); await env.region.getByRole('alert').waitFor(); await env.region.getByRole('button', { name: 'به‌روزرسانی', exact: true }).click(); await env.region.getByText('درخواستی با این فیلترها پیدا نشد.', { exact: true }).waitFor();
      assert(await env.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await env.close(); }
  });
  await step('lost verification recovers through tracking; closing a delayed read cannot overwrite the next dialog', async () => {
    records.length = 0; const env = await open();
    try {
      const dialog = await begin(env); loseVerify = true; await dialog.getByLabel('کد پیامکی شماره حساب').fill('123456'); await dialog.getByRole('button', { name: 'تأیید و ثبت درخواست', exact: true }).click();
      await dialog.getByRole('alert').waitFor(); await dialog.getByRole('button', { name: 'بررسی وضعیت', exact: true }).click(); await dialog.getByRole('button', { name: 'دانلود فایل JSON', exact: true }).waitFor();
      await dialog.getByRole('button', { name: 'بستن', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
      const held = new Promise(resolve => { holdDetail = resolve; }); await env.region.locator('button').filter({ hasText: 'جزئیات و پیگیری' }).first().click(); await held;
      await env.page.getByRole('dialog').getByRole('button', { name: 'بستن', exact: true }).click(); releaseDetail();
      await env.region.getByRole('button', { name: 'درخواست حذف حساب', exact: true }).click();
      await env.page.getByRole('dialog').getByLabel('دلیل درخواست (اختیاری)').waitFor(); assert.equal(await env.page.getByRole('dialog').getByRole('button', { name: 'دانلود فایل JSON', exact: true }).count(), 0);
    } finally { releaseDetail?.(); await env.close(); }
  });
  assert.deepEqual(errors, []);
} finally {
  await writeFile('artifacts/browser-audit/privacy-results.json', JSON.stringify({ base, scope: 'Synthetic API only; no real SMS/login or user writes', results, errors }, null, 2));
  await browser.close();
}
