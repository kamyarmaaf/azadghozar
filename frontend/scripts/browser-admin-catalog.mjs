// Synthetic catalog only: all API requests are intercepted; no real records are modified.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = 'http://localhost:3002', api = '/api/v1/catalog/';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const names = { brands: 'برندها', models: 'مدل‌ها', trims: 'تیپ‌ها', 'body-types': 'نوع بدنه' }, stamp = new Date().toISOString();
const records = Object.fromEntries(Object.keys(names).map(kind => [kind, new Map(Array.from({ length: kind === 'brands' ? 125 : 45 }, (_, index) => {
  const id = index + 1, number = String(id).padStart(3, '0');
  return [id, { id, name: `Catalog ${kind} ${number}`, name_fa: kind === 'body-types' ? '' : `${names[kind]} ${number}`, slug: `${kind}-${number}`, is_active: id % 5 !== 0, sort_order: 0, updated_at: stamp, created_at: stamp, brand: (id - 1) % 3 + 1, vehicle_model: id, body_type: '', country: '', logo_url: '', banner_url: '', production_start_year: null, production_end_year: null, engine_displacement_cc: null, power_hp: null, torque_nm: null, transmission: '', fuel_type: '', drivetrain: '' }];
}))]));
const field = (type = 'string', extra = {}) => ({ type, required: false, ...extra });
function schema(kind) {
  const fields = { id: field('integer', { read_only: true }), name: field('string', { required: true, max_length: 100 }), is_active: field('boolean'), sort_order: field('integer', { min_value: 0 }), updated_at: field('datetime', { read_only: true }), created_at: field('datetime', { read_only: true }) };
  if (kind !== 'body-types') Object.assign(fields, { name_fa: field(), slug: field('slug', { required: true }) });
  if (kind === 'brands') Object.assign(fields, { country: field(), logo: field('image upload'), banner: field('image upload'), logo_url: field('string', { read_only: true }), banner_url: field('string', { read_only: true }) });
  if (kind === 'models') Object.assign(fields, { brand: field('field', { required: true }), body_type: field('choice', { choices: [{ value: 'sedan', display_name: 'Sedan' }] }) });
  if (kind === 'trims') Object.assign(fields, { vehicle_model: field('field', { required: true }), production_start_year: field('integer', { min_value: 1886, max_value: 2100 }), production_end_year: field('integer', { min_value: 1886, max_value: 2100 }) });
  return fields;
}
function row(kind, item) {
  const value = { ...item };
  if (kind === 'models') value.brand_name = records.brands.get(value.brand)?.name;
  if (kind === 'trims') { const model = records.models.get(value.vehicle_model); value.model_name = model?.name; value.brand_name = records.brands.get(model?.brand)?.name; }
  return value;
}
let failList = false, failSave = false, stale = false, hold = false, release, revision = 0;
const results = [], errors = [], requests = [], writes = [];
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS', 'cache-control': 'no-store' };
const reply = (route, json, status = 200) => route.fulfill({ json, status, headers: cors }).catch(() => {});
const user = { id: 777733, role: 'admin', is_staff: true, username: 'synthetic-catalog', display_name: 'مدیر کاتالوگ', first_name: 'مدیر', last_name: 'کاتالوگ', profile_completed_at: stamp, phone_number: '', business_access: null };
await context.addInitScript(user => { localStorage.setItem('azadgozar-access-token', 'synthetic-catalog-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-catalog-refresh'); localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { isAuthenticated: true, currentUser: { id: user.id, role: 'admin', name: user.display_name, profileCompleted: true } } })); }, user);
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
  if (method === 'OPTIONS' && request.headers()['access-control-request-method']) return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, method, query: url.search, authenticated: Boolean(request.headers().authorization) });
  if (path.endsWith('/auth/me/')) return reply(route, user);
  if (path.endsWith('/operations/public/')) return reply(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, stats: {}, banners: [] });
  const match = path.match(/\/catalog\/(brands|models|trims|body-types)\/(?:([^/]+)\/)?$/);
  if (match) {
    const kind = match[1], key = decodeURIComponent(match[2] || ''), params = url.searchParams;
    if (method === 'OPTIONS') return reply(route, { actions: { POST: schema(kind) } });
    const current = key ? [...records[kind].values()].find(item => kind === 'body-types' ? item.id === Number(key) : item.slug === key) : null;
    if (method === 'GET' && key) return reply(route, row(kind, current));
    if (method === 'GET') {
      if (failList) { failList = false; return reply(route, { detail: 'خطای آزمایشی فهرست کاتالوگ' }, 503); }
      let items = [...records[kind].values()];
      if (!request.headers().authorization) items = items.filter(item => item.is_active);
      if (params.get('q')) items = items.filter(item => `${item.name} ${item.name_fa} ${row(kind, item).brand_name || ''} ${row(kind, item).model_name || ''}`.includes(params.get('q')));
      if (params.get('active')) items = items.filter(item => item.is_active === (params.get('active') === 'true'));
      if (kind === 'models' && params.get('brand')) items = items.filter(item => item.brand === Number(params.get('brand')));
      if (kind === 'trims' && params.get('model')) items = items.filter(item => item.vehicle_model === Number(params.get('model')));
      items.sort((a, b) => params.get('ordering') === 'newest' ? b.id - a.id : a.id - b.id);
      const size = Number(params.get('page_size') || 50), offset = (Number(params.get('page') || 1) - 1) * size;
      if (request.headers().authorization) assert.equal(size, 20);
      if (offset >= items.length && offset) return reply(route, {}, 404);
      const data = { count: items.length, results: items.slice(offset, offset + size).map(item => row(kind, item)), next: offset + size < items.length ? '?page=2' : null, previous: offset ? '?page=1' : null };
      if (hold) { hold = false; await new Promise(resolve => { release = resolve; }); }
      return reply(route, data);
    }
    if (method === 'POST' || method === 'PATCH') {
      const form = await new Response(request.postDataBuffer(), { headers: { 'content-type': request.headers()['content-type'] } }).formData();
      const body = Object.fromEntries(form); writes.push({ kind, method, body: Object.fromEntries([...form].map(([key, value]) => [key, typeof value === 'string' ? value : '<file>'])) });
      if (failSave) { failSave = false; return reply(route, { detail: 'خطای آزمایشی ذخیره کاتالوگ' }, 503); }
      if (stale && current) { stale = false; current.updated_at = new Date(Date.parse(stamp) + ++revision * 1000).toISOString(); }
      if (current && body.expected_updated_at !== current.updated_at) return reply(route, { detail: 'رکورد هم‌زمان ویرایش شده است.' }, 409);
      const item = current || { id: Math.max(...records[kind].keys()) + 1, name: '', name_fa: '', slug: '', created_at: stamp, sort_order: 0, is_active: true };
      for (const [key, value] of [...form]) {
        if (key === 'expected_updated_at') continue;
        if (typeof value !== 'string') item[key + '_url'] = '/images/test-catalog.png';
        else item[key] = key === 'is_active' ? value === 'true' : ['brand', 'vehicle_model', 'sort_order', 'production_start_year', 'production_end_year'].includes(key) ? value === '' ? null : Number(value) : value;
      }
      item.updated_at = new Date(Date.parse(stamp) + ++revision * 1000).toISOString(); records[kind].set(item.id, item);
      return reply(route, row(kind, item), current ? 200 : 201);
    }
  }
  assert.equal(method, 'GET', 'Unexpected write outside the synthetic catalog');
  return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
const panel = kind => page.getByRole('region', { name: 'مدیریت ' + names[kind], exact: true });
const item = (kind, id) => panel(kind).locator(`[data-catalog-id="${id}"]`);
const form = () => page.getByRole('form', { name: 'فرم کاتالوگ', exact: true });
async function navigate(path) { await page.evaluate(path => { history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, path); }
async function selectKind(kind) { await page.getByRole('button', { name: names[kind], exact: true }).click(); await panel(kind).getByRole('button', { name: 'پاک‌کردن فیلترها', exact: true }).click(); await item(kind, 1).waitFor(); }
async function save() { await form().getByRole('button', { name: 'ذخیره کاتالوگ', exact: true }).click(); await form().waitFor({ state: 'detached' }); }
async function fill(name, slug) { await form().locator('[name="name"]').fill(name); if (slug) await form().locator('[name="slug"]').fill(slug); }
async function step(name, work) { await work(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  await page.goto(base + '/privacy', { waitUntil: 'domcontentloaded', timeout: 90000 }); await page.getByRole('heading', { name: /حریم خصوصی/ }).first().waitFor();
  const warm = page.waitForResponse(response => response.url().includes('/catalog/body-types/')); await navigate('/cars'); await warm;
  await navigate('/dashboard/admin/catalog'); await item('brands', 1).waitFor();
  await step('catalog pages replace rows and server search finds records beyond the first 100', async () => {
    assert.equal(await panel('brands').locator('[data-catalog-id]').count(), 20);
    await panel('brands').getByRole('button', { name: 'بعدی', exact: true }).click(); await item('brands', 21).waitFor(); assert.equal(await item('brands', 1).count(), 0);
    await panel('brands').getByLabel('جست‌وجوی کاتالوگ', { exact: true }).fill('125'); await item('brands', 125).waitFor(); assert.equal(await panel('brands').locator('[data-catalog-id]').count(), 1);
    await panel('brands').getByLabel('وضعیت کاتالوگ', { exact: true }).selectOption('true'); await panel('brands').getByText('موردی با این فیلترها پیدا نشد.', { exact: true }).waitFor();
    await panel('brands').getByRole('button', { name: 'پاک‌کردن فیلترها', exact: true }).click(); await item('brands', 1).waitFor();
  });
  await step('a brand can be created with uploaded media', async () => {
    await panel('brands').getByRole('button', { name: 'افزودن مورد جدید', exact: true }).click(); await fill('New Catalog Brand', 'new-catalog-brand');
    await form().locator('[name="name_fa"]').fill('برند جدید');
    await form().locator('[name="logo"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6vfoAAAAASUVORK5CYII=', 'base64') });
    await save(); assert.equal(writes.at(-1).body.logo, '<file>'); assert.equal(writes.at(-1).body.is_active, 'true');
  });
  await step('model parent selection searches all brands instead of loading or truncating them', async () => {
    await selectKind('models'); await panel('models').getByRole('button', { name: 'افزودن مورد جدید', exact: true }).click(); await fill('New Catalog Model', 'new-catalog-model');
    await form().getByLabel('جست‌وجوی برند والد', { exact: true }).fill('125');
    await form().getByLabel('انتخاب برند والد', { exact: true }).selectOption('125'); await save(); assert.equal(writes.at(-1).body.brand, '125');
  });
  await step('trim creation selects its model and saves year limits', async () => {
    await selectKind('trims'); await panel('trims').getByRole('button', { name: 'افزودن مورد جدید', exact: true }).click(); await fill('New Catalog Trim', 'new-catalog-trim');
    await form().getByLabel('جست‌وجوی مدل والد', { exact: true }).fill('New Catalog Model'); await form().getByLabel('انتخاب مدل والد', { exact: true }).selectOption('46');
    await form().locator('[name="production_start_year"]').fill('2020'); await form().locator('[name="production_end_year"]').fill('2024'); await save(); assert.equal(writes.at(-1).body.vehicle_model, '46');
  });
  await step('new body styles invalidate the previously warm public form cache', async () => {
    await selectKind('body-types'); await panel('body-types').getByRole('button', { name: 'افزودن مورد جدید', exact: true }).click(); await fill('بدنهٔ جدید'); await save();
    const before = requests.filter(row => row.path === api + 'body-types/' && !row.authenticated).length;
    const updated = page.waitForResponse(response => response.url().includes('/catalog/body-types/')); await navigate('/cars'); await updated;
    assert(requests.filter(row => row.path === api + 'body-types/' && !row.authenticated).length > before);
    const field = page.getByText('نوع بدنه', { exact: true }).first().locator('..'); await field.getByRole('combobox').click(); await page.getByRole('option', { name: 'بدنهٔ جدید', exact: true }).waitFor(); await page.keyboard.press('Escape');
    await navigate('/dashboard/admin/catalog'); await item('brands', 1).waitFor();
  });
  await step('brand/model child navigation filters the server and retains the parent context', async () => {
    await panel('brands').getByLabel('جست‌وجوی کاتالوگ', { exact: true }).fill('125'); await item('brands', 125).getByRole('button', { name: 'مدل‌های این برند', exact: true }).click();
    await item('models', 46).waitFor(); assert.equal(await panel('models').locator('[data-catalog-id]').count(), 1);
    await item('models', 46).getByRole('button', { name: 'تیپ‌های این مدل', exact: true }).click(); await item('trims', 46).waitFor();
  });
  await step('stale edits preserve the draft and require an explicit refresh before deactivation', async () => {
    await item('trims', 46).getByRole('button', { name: 'ویرایش', exact: true }).click(); assert.equal(await form().locator('[name="slug"]').isEditable(), false);
    await form().locator('[name="name_fa"]').fill('پیش‌نویس ذخیره‌نشده'); stale = true;
    await form().getByRole('button', { name: 'ذخیره کاتالوگ', exact: true }).click(); await panel('trims').getByRole('button', { name: 'دریافت نسخهٔ تازه', exact: true }).waitFor(); assert.equal(await form().locator('[name="name_fa"]').inputValue(), 'پیش‌نویس ذخیره‌نشده');
    await panel('trims').getByRole('button', { name: 'دریافت نسخهٔ تازه', exact: true }).click(); await form().locator('[name="is_active"]').uncheck(); await save(); await item('trims', 46).getByText(/غیرفعال/).waitFor();
  });
  await step('obsolete reads are cancelled and read/write errors have recovery', async () => {
    await selectKind('brands'); hold = true;
    const started = page.waitForRequest(request => request.url().includes('/catalog/brands/') && new URL(request.url()).searchParams.get('q') === 'brands 00');
    await panel('brands').getByLabel('جست‌وجوی کاتالوگ', { exact: true }).fill('brands 00'); await started;
    const cancelled = page.waitForEvent('requestfailed', request => new URL(request.url()).searchParams.get('q') === 'brands 00');
    await panel('brands').getByLabel('جست‌وجوی کاتالوگ', { exact: true }).fill('brands 010'); await cancelled; await item('brands', 10).waitFor(); release();
    failList = true; await panel('brands').getByRole('button', { name: 'به‌روزرسانی فهرست', exact: true }).click(); await panel('brands').getByRole('button', { name: 'تلاش دوباره برای فهرست', exact: true }).click(); await item('brands', 10).waitFor();
    await item('brands', 10).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().locator('[name="name_fa"]').fill('پیش‌نویس جدید'); failSave = true;
    await form().getByRole('button', { name: 'ذخیره کاتالوگ', exact: true }).click(); await panel('brands').getByRole('alert').filter({ hasText: 'خطای آزمایشی ذخیره' }).waitFor(); assert.equal(await form().locator('[name="name_fa"]').inputValue(), 'پیش‌نویس جدید'); await save();
  });
  await step('all editors and the paged parent selector fit mobile', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const kind of Object.keys(names)) {
      await selectKind(kind); await item(kind, 1).getByRole('button', { name: 'ویرایش', exact: true }).click(); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await form().getByRole('button', { name: 'بستن فرم', exact: true }).click();
    }
    await selectKind('models'); await panel('models').getByRole('button', { name: 'افزودن مورد جدید', exact: true }).click(); await form().getByLabel('انتخاب برند والد', { exact: true }).waitFor(); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/admin-catalog-mobile.png' });
  });
  assert.deepEqual(errors, []);
} catch (error) { await page.screenshot({ path: 'artifacts/browser-audit/admin-catalog-failure.png', fullPage: true }).catch(() => {}); throw error; }
finally { release?.(); await writeFile('artifacts/browser-audit/admin-catalog-results.json', JSON.stringify({ results, errors, requests, writes }, null, 2)); await browser.close(); }
