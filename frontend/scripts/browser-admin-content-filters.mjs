// Synthetic API UI contract tests; no real content, files, users or SEO settings are changed.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = 'http://localhost:3002', root = '/api/v1/operations/';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const names = { articles: 'مقاله‌ها', videos: 'ویدیوها', faqs: 'پرسش‌های متداول', banners: 'بنرهای صفحه اصلی' };
const categories = { articles: ['news', 'buying_guide'], videos: ['education', 'rules'], faqs: ['general', 'buying'] };
const field = (type = 'string', extra = {}) => ({ type, required: false, ...extra });
function schema(kind) {
  const common = { id: field('integer', { read_only: true }), is_published: field('boolean'), sort_order: field('integer', { min_value: 0 }) };
  Object.assign(common, { is_archived: field('boolean'), published_at: field('datetime'), publication_state: field('choice', { choices: ['draft', 'published', 'scheduled', 'archived'].map(value => ({ value, display_name: value })) }) });
  if (kind !== 'banners') common.category = field('choice', { required: true, choices: categories[kind].map(value => ({ value, display_name: value })) });
  if (kind === 'faqs') return { ...common, question: field('string', { required: true }), answer: field('string', { required: true }) };
  if (kind === 'banners') return { ...common, title: field(), image: field('image upload'), image_alt: field(), video: field('file upload'), remove_video: field('boolean'), target_path: field() };
  return { ...common, title: field('string', { required: true }), slug: field('slug', { required: true }), ...(kind === 'articles' ? { summary: field('string', { required: true }), cover_image: field('image upload', { required: true }), read_time: field() } : { description: field(), thumbnail: field('image upload', { required: true }), video: field('file upload', { required: true }), duration: field() }), content: field('string', { required: kind === 'articles' }), author: field(), meta_title: field(), meta_description: field(), canonical_url: field(), image_alt: field(), robots_noindex: field('boolean'), robots_nofollow: field('boolean'), og_title: field(), og_description: field(), social_image: field('image upload') };
}
const records = Object.fromEntries(Object.keys(names).map(kind => [kind, new Map(Array.from({ length: 45 }, (_, index) => {
  const id = index + 1;
  return [id, { id, title: id === 5 ? 'محتوای ویژه برای جستجو' : `عنوان ${kind} ${id}`, question: id === 5 ? 'پرسش ویژه برای جستجو' : `پرسش ${id}`, answer: `پاسخ اختصاصی ${id}`, slug: `${kind}-item-${id}`, category: categories[kind]?.[id % 2], author: id % 2 ? 'نویسنده دوم' : 'نویسنده منتخب', is_published: id <= 21, sort_order: 0, robots_noindex: id % 2 === 0, robots_nofollow: true, content: `متن کامل ${kind} ${id}`, summary: 'خلاصه قبلی', description: 'شرح کامل ویدیو', meta_title: 'عنوان سئوی قبلی', meta_description: 'توضیح سئوی قبلی', canonical_url: `https://synthetic.invalid/${kind}/${id}`, og_title: 'عنوان اشتراک‌گذاری', og_description: 'متن اشتراک‌گذاری', image_alt: 'متن پوستر', cover_image: 'http://localhost:8000/media/old-cover.jpg', thumbnail: 'http://localhost:8000/media/old-thumb.jpg', social_image: 'http://localhost:8000/media/old-social.jpg', video: kind !== 'banners' || id % 2 === 0 || id % 5 === 0 ? 'http://localhost:8000/media/old-video.mp4' : null, image: kind === 'banners' && (id % 2 === 1 || id % 5 === 0) ? 'http://localhost:8000/media/old-banner.jpg' : null, target_path: id === 5 ? '/auctions' : '/cars', read_time: '۸ دقیقه', duration: '02:30' }];
}))]));
for (const rows of Object.values(records)) for (const item of rows.values()) { item.is_archived = false; item.published_at = new Date(Date.now() - 86400000).toISOString(); }
function publicationState(item) { return item.is_archived ? 'archived' : !item.is_published ? 'draft' : Date.parse(item.published_at) > Date.now() ? 'scheduled' : 'published'; }
function summary(kind, item) {
  const keys = kind === 'banners' ? ['id', 'title', 'target_path', 'is_published', 'sort_order'] : kind === 'faqs' ? ['id', 'question', 'category', 'is_published', 'sort_order'] : ['id', 'title', 'slug', 'category', 'author', 'is_published', 'sort_order', 'robots_noindex'];
  return { ...Object.fromEntries(keys.map(key => [key, item[key]])), publication_state: publicationState(item), is_archived: item.is_archived, published_at: item.published_at, ...(kind === 'banners' ? { has_image: !!item.image, has_video: !!item.video } : {}) };
}
const requests = [], writes = [], results = [], errors = [];
const assets = new Map(Array.from({ length: 45 }, (_, i) => [i + 1, { id: i + 1, url: `/media/article-editor/${i + 1}.webp`, original_name: `photo-${String(i + 1).padStart(3, '0')}.png`, alt_text: `تصویر ${i + 1}`, width: 1200, height: 800, size: 12000 }]));
let failImages = false, failUpload = false, holdUpload = false, uploadStarted, releaseUpload;
let failList = false, failDetail = false, failSave = false, holdRead = false, holdDetail = false, readStarted, releaseRead, detailStarted, releaseDetail;
const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
const reply = (route, json, status = 200) => route.fulfill({ status, json, headers: { ...cors, 'cache-control': 'private, no-store' } }).catch(() => {});
const user = { id: 777801, username: 'synthetic-cms', display_name: 'مدیر آزمون محتوا', first_name: 'مدیر', last_name: 'محتوا', role: 'admin', is_staff: true, profile_completed_at: new Date().toISOString(), business_access: null };
await context.addInitScript(user => {
  localStorage.setItem('azadgozar-access-token', 'synthetic-cms-access'); localStorage.setItem('azadgozar-refresh-token', 'synthetic-cms-refresh');
  localStorage.setItem('azadgozar-auth', JSON.stringify({ version: 0, state: { currentUser: { id: user.id, name: user.display_name, role: 'admin', dashboardPage: 'admin-dashboard', profileCompleted: true }, isAuthenticated: true } }));
}, user);
await context.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
  if (method === 'OPTIONS' && request.headers()['access-control-request-method']) return route.fulfill({ status: 204, headers: cors });
  requests.push({ path, query: url.search, method });
  if (path.endsWith('/auth/me/')) return reply(route, user);
  if (path === root + 'public/') return reply(route, { settings: { site_name: 'آزمون محلی', newsletter_enabled: false }, banners: [], stats: {} });
  if (path.endsWith('/auth/dashboard/summary/')) return reply(route, { scope: 'platform', metrics: {}, user_growth: [], recent_admin_actions: [], business: null });
  if (path === root + 'article-images/') {
    if (method === 'POST') {
      if (failUpload) { failUpload = false; return reply(route, { detail: 'خطای آزمایشی بارگذاری تصویر' }, 503); }
      const body = await new Response(request.postDataBuffer(), { headers: { 'content-type': request.headers()['content-type'] } }).formData();
      if (holdUpload) { holdUpload = false; uploadStarted(); await new Promise(resolve => { releaseUpload = resolve; }); }
      const id = Math.max(...assets.keys()) + 1, asset = { id, url: `/media/article-editor/${id}.webp`, original_name: body.get('image').name, alt_text: body.get('alt_text'), width: 1200, height: 800, size: 12000 };
      assets.set(id, asset); return reply(route, asset, 201);
    }
    if (failImages) { failImages = false; return reply(route, { detail: 'خطای آزمایشی کتابخانه تصاویر' }, 503); }
    let rows = [...assets.values()].reverse(); const q = url.searchParams.get('q'); if (q) rows = rows.filter(item => `${item.original_name} ${item.alt_text}`.includes(q));
    const offset = (Number(url.searchParams.get('page') || 1) - 1) * 20;
    return reply(route, { count: rows.length, results: rows.slice(offset, offset + 20), next: offset + 20 < rows.length ? '?page=2' : null, previous: offset ? '?page=1' : null });
  }
  const match = path.match(/\/operations\/(articles|videos|faqs|banners)\/(?:(\d+)\/)?$/);
  if (match) {
    const kind = match[1], id = Number(match[2]);
    if (method === 'OPTIONS') return reply(route, { actions: { POST: schema(kind) } });
    if (method === 'GET' && !id) {
      if (failList) { failList = false; return reply(route, { detail: 'خطای آزمایشی دریافت فهرست محتوا' }, 503); }
      const params = url.searchParams, q = params.get('q') || '';
      let rows = [...records[kind].values()];
      if (q) rows = rows.filter(item => /^\d+$/.test(q) ? item.id === Number(q) : q.split(/\s+/).every(term => (kind === 'faqs' ? `${item.question} ${item.answer}` : kind === 'banners' ? `${item.title} ${item.target_path} ${item.image_alt}` : `${item.title} ${item.slug} ${item.author}`).includes(term)));
      if (params.get('publication')) rows = rows.filter(item => publicationState(item) === params.get('publication'));
      if (params.get('category')) rows = rows.filter(item => item.category === params.get('category'));
      if (params.get('indexing')) rows = rows.filter(item => item.robots_noindex === (params.get('indexing') === 'noindex'));
      if (params.get('media')) rows = rows.filter(item => params.get('media') === 'empty' ? !item.image && !item.video : !!item[params.get('media')]);
      const order = params.get('ordering') || (kind === 'banners' ? 'display' : 'newest'); rows.sort((a, b) => order === 'newest' ? b.id - a.id : order === 'display' ? a.sort_order - b.sort_order || a.id - b.id : a.id - b.id);
      const offset = (Number(params.get('page') || 1) - 1) * 20;
      if (offset && offset >= rows.length) return reply(route, { detail: 'Invalid page.' }, 404);
      const body = { results: rows.slice(offset, offset + 20).map(item => summary(kind, item)), count: rows.length, next: offset + 20 < rows.length ? '?page=2' : null, previous: offset ? '?page=1' : null };
      if (holdRead) { holdRead = false; readStarted(); await new Promise(resolve => { releaseRead = resolve; }); }
      return reply(route, body);
    }
    if (method === 'GET' && id) {
      if (failDetail) { failDetail = false; return reply(route, { detail: 'خطای آزمایشی محتوای کامل' }, 503); }
      const body = { ...records[kind].get(id), publication_state: publicationState(records[kind].get(id)) };
      if (holdDetail) { holdDetail = false; detailStarted(); await new Promise(resolve => { releaseDetail = resolve; }); }
      return reply(route, body);
    }
    if (method === 'PATCH' || method === 'POST') {
      const body = Object.fromEntries(await new Response(request.postDataBuffer(), { headers: { 'content-type': request.headers()['content-type'] } }).formData());
      writes.push({ kind, id, body: Object.fromEntries(Object.entries(body).map(([key, value]) => [key, typeof value === 'string' ? value : '<file>'])) });
      if (failSave) { failSave = false; return reply(route, { detail: 'خطای آزمایشی ذخیره محتوا' }, 503); }
      const item = records[kind].get(id);
      for (const [key, value] of Object.entries(body)) if (typeof value === 'string') item[key] = ['is_published', 'is_archived', 'robots_noindex', 'robots_nofollow', 'remove_video'].includes(key) ? value === 'true' : key === 'sort_order' ? Number(value) : value;
      if (body.publication_state) {
        item.is_archived = body.publication_state === 'archived';
        item.is_published = ['published', 'scheduled'].includes(body.publication_state);
        if (body.publication_state === 'published' && Date.parse(item.published_at) > Date.now()) item.published_at = new Date().toISOString();
      }
      return reply(route, { ...item, publication_state: publicationState(item) });
    }
  }
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  return reply(route, { results: [], count: 0, next: null, previous: null, unread_count: 0 });
});
const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', error => errors.push(error.message));
await context.route('**/media/article-editor/**', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6vfoAAAAASUVORK5CYII=', 'base64') }));
const panel = kind => page.getByRole('region', { name: 'مدیریت محتوای ' + names[kind], exact: true });
const row = (kind, id) => panel(kind).locator(`[data-content-id="${id}"]`);
const form = () => page.getByRole('form', { name: 'فرم مدیریت محتوا', exact: true });
async function go(path = '/dashboard/admin/content') {
  if (page.url().startsWith(base)) await page.evaluate(path => { history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
  else await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 180000 });
}
async function switchKind(kind) { await page.getByRole('button', { name: names[kind], exact: true }).click(); await row(kind, kind === 'banners' ? 1 : 45).waitFor(); }
async function count(kind, expected) { await page.waitForFunction(({ label, expected }) => document.querySelectorAll(`[aria-label="${label}"] [data-content-id]`).length === expected, { label: 'مدیریت محتوای ' + names[kind], expected }); }
async function clear(kind) { await panel(kind).getByRole('button', { name: 'پاک کردن فیلترها', exact: true }).click(); }
async function step(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
await mkdir('artifacts/browser-audit', { recursive: true });
try {
  if (!process.env.ARTICLE_EDITOR_ONLY) {
  await step('magazine has bounded pages, server search across pages and resets page on filtering', async () => {
    await go('/dashboard/admin/magazine'); await row('articles', 45).waitFor(); await count('articles', 20);
    await panel('articles').getByRole('button', { name: 'بعدی', exact: true }).click(); await row('articles', 25).waitFor(); assert.equal(await row('articles', 45).count(), 0);
    await panel('articles').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('محتوای ویژه'); await row('articles', 5).waitFor(); await count('articles', 1);
    const params = new URLSearchParams(requests.filter(item => item.path === root + 'articles/' && item.method === 'GET').at(-1).query); assert.equal(params.get('page'), '1'); assert.equal(params.get('q'), 'محتوای ویژه');
  });
  await step('publication/category/noindex filters combine and ordering works on the server', async () => {
    await clear('articles'); await row('articles', 45).waitFor();
    await panel('articles').getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('published');
    await panel('articles').getByLabel('فیلتر دسته‌بندی محتوا', { exact: true }).selectOption('news');
    await panel('articles').getByLabel('فیلتر تنظیم ایندکس', { exact: true }).selectOption('noindex'); await row('articles', 20).waitFor(); await count('articles', 10);
    await panel('articles').getByLabel('ترتیب فهرست محتوا', { exact: true }).selectOption('oldest'); await row('articles', 2).waitFor();
    assert.equal(await panel('articles').locator('[data-content-id]').first().getAttribute('data-content-id'), '2');
    await clear('articles'); await row('articles', 45).waitFor();
  });
  await step('full editor fetch recovers, retains an unsaved draft during search and preserves files/SEO on save', async () => {
    records.articles.get(45).content = 'متن تازه پیش از بازکردن فرم'; failDetail = true;
    await row('articles', 45).getByRole('button', { name: 'ویرایش', exact: true }).click(); await panel('articles').getByRole('alert').filter({ hasText: 'محتوای کامل' }).waitFor();
    assert.equal(await form().count(), 0); await panel('articles').getByRole('button', { name: 'دریافت دوبارهٔ محتوای کامل', exact: true }).click();
    await form().waitFor(); assert.equal(await form().locator('[name="content"]').inputValue(), 'متن تازه پیش از بازکردن فرم');
    assert.equal(await form().locator('[name="canonical_url"]').inputValue(), records.articles.get(45).canonical_url);
    await form().locator('[name="meta_description"]').fill('توضیح سئوی اصلاح‌شده');
    await panel('articles').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('مورد ناموجود'); await panel('articles').getByText('موردی با این فیلترها پیدا نشد.', { exact: true }).waitFor();
    assert.equal(await form().locator('[name="meta_description"]').inputValue(), 'توضیح سئوی اصلاح‌شده');
    failSave = true; await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await panel('articles').getByRole('alert').filter({ hasText: 'ذخیره محتوا' }).waitFor();
    const before = writes.length; await form().getByRole('button', { name: 'ذخیره', exact: true }).evaluate(button => { button.click(); button.click(); });
    await form().waitFor({ state: 'detached' }); assert.equal(writes.length - before, 1);
    const item = records.articles.get(45); assert.equal(item.content, 'متن تازه پیش از بازکردن فرم'); assert.equal(item.meta_description, 'توضیح سئوی اصلاح‌شده'); assert.equal(item.cover_image, 'http://localhost:8000/media/old-cover.jpg'); assert.equal(item.robots_nofollow, true);
    assert.equal('cover_image' in writes.at(-1).body, false); assert.equal('social_image' in writes.at(-1).body, false);
  });
  await step('video filters work and editing retrieves complete text plus the existing video', async () => {
    await go(); await row('articles', 45).waitFor(); await switchKind('videos');
    await panel('videos').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('نویسنده منتخب');
    await panel('videos').getByLabel('فیلتر دسته‌بندی محتوا', { exact: true }).selectOption('education'); await panel('videos').getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('published'); await row('videos', 20).waitFor(); await count('videos', 10);
    await row('videos', 20).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor();
    assert.equal(await form().locator('[name="content"]').inputValue(), 'متن کامل videos 20'); assert(await form().getByRole('link', { name: 'مشاهده فایل فعلی', exact: true }).count() >= 2);
    const video = records.videos.get(20).video; await form().locator('[name="description"]').fill('شرح ویدیوی اصلاح‌شده'); await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await form().waitFor({ state: 'detached' });
    assert.equal(records.videos.get(20).video, video); assert.equal(records.videos.get(20).description, 'شرح ویدیوی اصلاح‌شده'); assert.equal('video' in writes.at(-1).body, false);
  });
  await step('FAQ answer search works; editing the last published page recovers to the previous page', async () => {
    records.faqs.get(5).answer = 'پاسخ اختصاصی یکتا';
    await switchKind('faqs'); await panel('faqs').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('اختصاصی یکتا'); await row('faqs', 5).waitFor(); await count('faqs', 1);
    await clear('faqs'); await row('faqs', 45).waitFor(); await panel('faqs').getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('published'); await row('faqs', 21).waitFor();
    await panel('faqs').getByRole('button', { name: 'بعدی', exact: true }).click(); await row('faqs', 1).waitFor(); await row('faqs', 1).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor();
    assert.equal(await form().locator('[name="answer"]').inputValue(), 'پاسخ اختصاصی 1'); await form().getByLabel('وضعیت انتشار محتوا', { exact: true }).selectOption('draft'); await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await row('faqs', 21).waitFor(); await count('faqs', 20); assert.equal(await row('faqs', 1).count(), 0);
  });
  await step('banner media, publication and target search keep full media when editing', async () => {
    await switchKind('banners'); await panel('banners').getByLabel('فیلتر نوع رسانه', { exact: true }).selectOption('video'); await panel('banners').getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('published'); await row('banners', 2).waitFor();
    assert.equal(await row('banners', 1).count(), 0); await panel('banners').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('/auctions'); await row('banners', 5).waitFor(); await count('banners', 1);
    await row('banners', 5).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor(); assert.equal(await form().locator('[name="target_path"]').inputValue(), '/auctions');
    const image = records.banners.get(5).image, video = records.banners.get(5).video; await form().locator('[name="image_alt"]').fill('توضیح پوستر جدید'); await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await form().waitFor({ state: 'detached' });
    assert.equal(records.banners.get(5).image, image); assert.equal(records.banners.get(5).video, video);
  });
  await step('stale searches and stale detail reads are cancelled instead of overwriting another record', async () => {
    await switchKind('articles'); holdRead = true; const started = new Promise(resolve => { readStarted = resolve; });
    await panel('articles').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('عنوان'); await started;
    const cancelled = page.waitForEvent('requestfailed', request => request.url().includes('/operations/articles/'));
    await panel('articles').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('ویژه'); await cancelled; await row('articles', 5).waitFor(); releaseRead(); await count('articles', 1);
    await clear('articles'); await row('articles', 45).waitFor(); holdDetail = true; const detailPending = new Promise(resolve => { detailStarted = resolve; });
    await row('articles', 45).getByRole('button', { name: 'ویرایش', exact: true }).click(); await detailPending;
    const detailCancelled = page.waitForEvent('requestfailed', request => request.url().endsWith('/operations/articles/45/'));
    await row('articles', 44).getByRole('button', { name: 'ویرایش', exact: true }).click(); await detailCancelled; await form().waitFor(); releaseDetail(); assert.equal(await form().locator('[name="slug"]').inputValue(), 'articles-item-44');
    await form().getByRole('button', { name: 'بستن', exact: true }).click();
  });
  await step('list failures have retry and metadata is reused across queries and pages', async () => {
    const before = requests.filter(item => item.path === root + 'articles/' && item.method === 'OPTIONS').length;
    failList = true; await panel('articles').getByRole('button', { name: 'بارگیری دوباره', exact: true }).click(); await panel('articles').getByRole('alert').filter({ hasText: 'فهرست محتوا' }).waitFor(); assert.equal(await panel('articles').getByText('موردی ثبت نشده است.', { exact: true }).count(), 0);
    await panel('articles').getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await row('articles', 45).waitFor(); assert.equal(requests.filter(item => item.path === root + 'articles/' && item.method === 'OPTIONS').length, before);
  });
  await step('all four resource filters and their full editors fit a mobile viewport', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const kind of Object.keys(names)) {
      if (kind !== 'articles') await switchKind(kind);
      await panel(kind).getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('5'); await row(kind, 5).waitFor(); await count(kind, 1);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await row(kind, 5).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor(); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (kind === 'banners') await page.screenshot({ path: 'artifacts/browser-audit/admin-content-mobile.png', fullPage: true });
      await form().getByRole('button', { name: 'بستن', exact: true }).click();
    }
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const kind of Object.keys(names)) {
    await step(`${kind}: Persian publication schedule, archive, restore and preserved files`, async () => {
      await switchKind(kind);
      await panel(kind).getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('5'); await row(kind, 5).waitFor();
      const before = { ...records[kind].get(5) };
      await row(kind, 5).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor();
      await form().getByLabel('وضعیت انتشار محتوا', { exact: true }).selectOption('scheduled');
      const beforeWrites = writes.length;
      await form().getByRole('button', { name: 'ذخیره', exact: true }).click();
      await panel(kind).getByRole('alert').filter({ hasText: 'تاریخ و ساعت آینده' }).waitFor(); assert.equal(writes.length, beforeWrites);
      await form().getByRole('button', { name: 'انتخاب زمان انتشار شمسی', exact: true }).click();
      const calendar = page.getByLabel('تقویم شمسی انتشار محتوا', { exact: true });
      await calendar.locator('button[data-day]:not([disabled])').last().click();
      await calendar.getByRole('combobox', { name: 'ساعت انتشار', exact: true }).selectOption('23');
      await calendar.getByRole('combobox', { name: 'دقیقه انتشار', exact: true }).selectOption('59');
      await calendar.getByRole('button', { name: 'تأیید زمان انتشار', exact: true }).click();
      const iso = await form().locator('[name="published_at"]').inputValue();
      assert(Date.parse(iso) > Date.now());
      assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)), '23:59');
      await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await form().waitFor({ state: 'detached' });
      await row(kind, 5).getByText('زمان‌بندی‌شده · #5', { exact: true }).waitFor();
      assert.equal(writes.at(-1).body.publication_state, 'scheduled'); assert.equal(writes.at(-1).body.published_at, iso);
      assert.equal('is_published' in writes.at(-1).body, false); assert.equal('is_archived' in writes.at(-1).body, false);
      await panel(kind).getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('scheduled'); await row(kind, 5).waitFor(); await count(kind, 1);
      await row(kind, 5).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor();
      assert.equal(await form().getByLabel('وضعیت انتشار محتوا', { exact: true }).inputValue(), 'scheduled');
      assert.equal(Date.parse(await form().locator('[name="published_at"]').inputValue()), Date.parse(iso));
      await form().getByLabel('وضعیت انتشار محتوا', { exact: true }).selectOption('archived');
      await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await form().waitFor({ state: 'detached' });
      await panel(kind).getByText('موردی با این فیلترها پیدا نشد.', { exact: true }).waitFor();
      await panel(kind).getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('archived'); await row(kind, 5).getByText('بایگانی‌شده · #5', { exact: true }).waitFor();
      await row(kind, 5).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor();
      await form().getByLabel('وضعیت انتشار محتوا', { exact: true }).selectOption('published');
      await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await form().waitFor({ state: 'detached' });
      await panel(kind).getByLabel('فیلتر وضعیت انتشار', { exact: true }).selectOption('published'); await row(kind, 5).getByText('منتشرشده · #5', { exact: true }).waitFor();
      for (const key of ['content', 'answer', 'video', 'image', 'canonical_url']) assert.equal(records[kind].get(5)[key], before[key]);
      await clear(kind);
    });
  }
  await step('Persian publication calendar remains scrollable and usable on mobile', async () => {
    await page.setViewportSize({ width: 390, height: 700 });
    await panel('banners').getByLabel('جست‌وجوی محتوای مدیریت', { exact: true }).fill('5'); await row('banners', 5).waitFor();
    await row('banners', 5).getByRole('button', { name: 'ویرایش', exact: true }).click(); await form().waitFor();
    await form().getByLabel('وضعیت انتشار محتوا', { exact: true }).selectOption('scheduled');
    await form().getByRole('button', { name: 'انتخاب زمان انتشار شمسی', exact: true }).click();
    const calendar = page.getByLabel('تقویم شمسی انتشار محتوا', { exact: true });
    await calendar.getByRole('combobox', { name: 'دقیقه انتشار', exact: true }).scrollIntoViewIfNeeded();
    await calendar.getByRole('combobox', { name: 'دقیقه انتشار', exact: true }).selectOption('30');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/browser-audit/content-publication-mobile.png' });
  });
  }
  const articleEditor = () => page.getByRole('region', { name: 'ویرایشگر متن مقاله', exact: true });
  const library = () => page.getByRole('region', { name: 'کتابخانهٔ تصاویر مقاله', exact: true });
  const bodyValue = () => form().locator('[name="content"]').inputValue();
  const waitBody = text => page.waitForFunction(text => document.querySelector('[name="content"]')?.value.includes(text), text);
  await step('article visual editing, source and preview share one draft without modifying stored SEO', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 }); await go('/dashboard/admin/magazine'); await row('articles', 45).getByRole('button', { name: 'ویرایش', exact: true }).click();
    const editable = articleEditor().locator('[contenteditable="true"]'); await editable.waitFor({ timeout: 120000 });
    await editable.fill('پاراگراف آزمایشی ویرایش دیداری'); await waitBody('پاراگراف آزمایشی');
    await articleEditor().getByRole('button', { name: 'کد متن', exact: true }).click();
    await articleEditor().getByLabel('کد متن مقاله', { exact: true }).fill('## عنوان بخش\n\nمتن **پررنگ** و [پیوند](/cars)\n\nپاراگراف آخر');
    await articleEditor().getByRole('button', { name: 'پیش‌نمایش مقاله', exact: true }).click();
    await articleEditor().getByRole('heading', { name: 'عنوان بخش', exact: true }).waitFor(); await articleEditor().getByRole('link', { name: 'پیوند', exact: true }).waitFor();
    await articleEditor().getByRole('button', { name: 'ویرایش دیداری', exact: true }).click(); await editable.waitFor(); assert((await bodyValue()).includes('**پررنگ**'));
  });
  await step('image upload errors retain the draft; an in-flight upload blocks saving and retry inserts ALT/caption', async () => {
    await articleEditor().getByRole('button', { name: 'کتابخانهٔ تصاویر', exact: true }).click(); await library().locator('[data-library-image="45"]').waitFor();
    await library().getByLabel('فایل تصویر جدید', { exact: true }).setInputFiles({ name: 'inline.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6vfoAAAAASUVORK5CYII=', 'base64') });
    await library().getByLabel('متن جایگزین تصویر جدید', { exact: true }).fill('خودروی [آبی]'); await library().getByLabel('توضیح زیر تصویر جدید', { exact: true }).fill('توضیح زیر تصویر');
    const before = await bodyValue(); failUpload = true; await library().getByRole('button', { name: 'بارگذاری و درج در متن', exact: true }).click(); await library().getByRole('alert').filter({ hasText: 'خطای آزمایشی بارگذاری' }).waitFor(); assert.equal(await bodyValue(), before);
    holdUpload = true; const started = new Promise(resolve => { uploadStarted = resolve; }); await library().getByRole('button', { name: 'بارگذاری و درج در متن', exact: true }).click(); await started;
    assert.equal(await form().getByRole('button', { name: 'ذخیره', exact: true }).isEnabled(), false); releaseUpload(); await waitBody('/media/article-editor/46.webp');
    assert((await bodyValue()).includes('توضیح زیر تصویر')); await articleEditor().getByRole('button', { name: 'پیش‌نمایش مقاله', exact: true }).click(); await articleEditor().getByRole('img', { name: 'خودروی [آبی]', exact: true }).first().waitFor();
    failSave = true; await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await panel('articles').getByRole('alert').filter({ hasText: 'خطای آزمایشی ذخیره' }).waitFor(); assert((await bodyValue()).includes('46.webp'));
    await form().getByRole('button', { name: 'ذخیره', exact: true }).click(); await form().waitFor({ state: 'detached' }); assert(writes.at(-1).body.content.includes('46.webp')); assert.equal('cover_image' in writes.at(-1).body, false);
    await row('articles', 45).getByRole('button', { name: 'ویرایش', exact: true }).click(); await articleEditor().waitFor(); assert((await bodyValue()).includes('46.webp'));
  });
  await step('image settings, ordering and removing affect only the selected image in the article', async () => {
    await articleEditor().getByRole('button', { name: 'کد متن', exact: true }).click();
    await articleEditor().getByLabel('کد متن مقاله', { exact: true }).fill('## قبل\n\n![اول](/media/article-editor/1.webp)\n\nپاراگراف بعد\n\n![دوم](/media/article-editor/2.webp)');
    await articleEditor().getByRole('button', { name: /تصاویر داخل متن/ }).click();
    const card = articleEditor().locator('[data-inline-image]').first(); await card.getByLabel('متن جایگزین (Alt)', { exact: true }).fill('متن جایگزین تازه'); await card.getByLabel('توضیح زیر تصویر', { exact: true }).fill('توضیح تازه'); await card.getByRole('button', { name: 'اعمال تنظیمات تصویر', exact: true }).click();
    assert((await bodyValue()).includes('متن جایگزین تازه')); await card.getByRole('button', { name: 'پایین‌تر', exact: true }).click();
    const moved = await bodyValue(); assert(moved.indexOf('پاراگراف بعد') < moved.indexOf('1.webp'));
    await card.getByRole('button', { name: 'حذف از متن', exact: true }).click(); assert.equal((await bodyValue()).includes('1.webp'), false); assert((await bodyValue()).includes('2.webp')); assert(assets.has(1));
  });
  await step('image library pages stay bounded, searches find older uploads and failures can retry', async () => {
    await articleEditor().getByRole('button', { name: 'کتابخانهٔ تصاویر', exact: true }).click(); await library().locator('[data-library-image="46"]').waitFor(); assert.equal(await library().locator('[data-library-image]').count(), 20);
    await library().getByRole('button', { name: 'بعدی', exact: true }).click(); await library().locator('[data-library-image="26"]').waitFor(); assert.equal(await library().locator('[data-library-image="46"]').count(), 0);
    failImages = true; await library().getByLabel('جست‌وجوی تصاویر', { exact: true }).fill('photo-001'); await library().getByRole('button', { name: 'دریافت دوبارهٔ تصاویر', exact: true }).click(); await library().locator('[data-library-image="1"]').waitFor(); assert.equal(await library().locator('[data-library-image]').count(), 1);
    await library().getByRole('button', { name: 'درج در متن', exact: true }).click(); await waitBody('1.webp');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const mode of ['ویرایش دیداری', 'کد متن', 'پیش‌نمایش مقاله']) { await articleEditor().getByRole('button', { name: mode, exact: true }).click(); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); }
    await page.screenshot({ path: 'artifacts/browser-audit/article-editor-mobile.png', fullPage: true });
  });
  await step('unsupported legacy Markdown falls back to source intact and preview never runs raw HTML', async () => {
    await form().getByRole('button', { name: 'بستن', exact: true }).click(); const text = '<script>window.__articleUnsafe = true</script>\n\n```python\nprint("legacy")\n```'; records.articles.get(45).content = text;
    await row('articles', 45).getByRole('button', { name: 'ویرایش', exact: true }).click(); await articleEditor().getByLabel('کد متن مقاله', { exact: true }).waitFor({ timeout: 120000 }); assert.equal(await bodyValue(), text);
    await articleEditor().getByRole('button', { name: 'پیش‌نمایش مقاله', exact: true }).click(); assert.equal(await page.evaluate(() => window.__articleUnsafe), undefined);
  });
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(error); await page.screenshot({ path: 'artifacts/browser-audit/admin-content-failure.png', fullPage: true }).catch(() => {}); console.error(JSON.stringify(errors)); throw error;
} finally {
  releaseRead?.(); releaseDetail?.(); releaseUpload?.(); await writeFile('artifacts/browser-audit/admin-content-filters-results.json', JSON.stringify({ api: 'synthetic UI only; real API covered separately by PostgreSQL tests', results, requests, writes, errors }, null, 2)); await browser.close();
}
