// Uses an independent browser and the isolated test API, never the user's session.
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1';
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(60000);
const stamp = Date.now(), slug = 'seo-browser-' + stamp;
const title = 'آزمون واقعی سئو ' + stamp;
const results = [], errors = [], created = [];
let headers;
page.on('pageerror', error => errors.push(error.message));
await mkdir('artifacts/browser-audit', { recursive: true });
const form = () => page.getByRole('form', { name: 'فرم مدیریت محتوا', exact: true });
const row = () => page.locator('div.divide-y > div').filter({ hasText: title });
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); await page.screenshot({ path: 'artifacts/browser-audit/content-seo-failure.png', fullPage: true }); throw error; }
}
async function save(kind, method) {
  const pending = page.waitForResponse(r => r.url().includes('/operations/' + kind + '/') && r.request().method() === method);
  await form().getByRole('button', { name: 'ذخیره', exact: true }).click();
  const response = await pending;
  assert.equal(response.status(), method === 'POST' ? 201 : 200, await response.text());
  const data = await response.json();
  if (method === 'POST') created.push([kind, data.id]);
  await form().waitFor({ state: 'hidden' });
  return data;
}
try {
  await step('admin login and both editor routes load', async () => {
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-seo-admin');
    await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-SEO-Fixture-2026!');
    await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click();
    await page.waitForURL('**/dashboard/admin', { timeout: 90000 });
    const token = await page.evaluate(() => localStorage.getItem('azadgozar-access-token'));
    assert.ok(token); headers = { Authorization: 'Bearer ' + token };
    await page.goto(base + '/dashboard/admin/magazine', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'ایجاد مورد جدید', exact: true }).click();
    await form().locator('[name="meta_title"]').waitFor();
  });
  let article;
  await step('draft uploads cover and sharing image, saves SEO and stays private', async () => {
    await form().locator('[name="title"]').fill(title);
    await form().locator('[name="slug"]').fill(slug);
    await form().locator('[name="summary"]').fill('خلاصهٔ مقالهٔ آزمایشی');
    await form().locator('[name="content"]').fill('## متن اصلی\nاین محتوا فقط در دیتابیس آزمایشی است.');
    await form().locator('[name="cover_image"]').setInputFiles('public/images/body-types-premium.webp');
    await form().locator('[name="social_image"]').setInputFiles('public/images/body-types-premium.webp');
    await form().locator('[name="meta_title"]').fill('عنوان سئوی آزمایشی');
    await form().locator('[name="meta_description"]').fill('توضیح متای آزمایشی');
    await form().locator('[name="canonical_url"]').fill(base + '/magazine/' + slug);
    await form().locator('[name="image_alt"]').fill('تصویر خودروی آزمایشی');
    await form().locator('[name="og_title"]').fill('عنوان اشتراک آزمایشی');
    await form().locator('[name="robots_noindex"]').check();
    await form().locator('[name="robots_nofollow"]').check();
    article = await save('articles', 'POST');
    assert.equal(article.is_published, false);
    assert.ok(article.social_image && article.cover_image);
    assert.equal((await page.request.get(api + '/content/articles/' + slug + '/')).status(), 404);
    assert.equal((await page.request.get(api + '/content/seo/?path=/magazine/' + slug)).status(), 404);
  });
  await step('editing from content tab preserves uploads and publishes the same article', async () => {
    await page.goto(base + '/dashboard/admin/content', { waitUntil: 'domcontentloaded' });
    await row().getByRole('button', { name: 'ویرایش', exact: true }).click();
    assert.equal(await form().locator('[name="meta_title"]').inputValue(), 'عنوان سئوی آزمایشی');
    assert.equal(await form().locator('[name="robots_noindex"]').isChecked(), true);
    await form().locator('[name="is_published"]').check();
    const saved = await save('articles', 'PATCH');
    assert.equal(saved.cover_image, article.cover_image);
    assert.equal(saved.social_image, article.social_image);
  });
  await step('public HTML and rendered page have real canonical, metadata, alt and JSON-LD', async () => {
    const response = await page.goto(base + '/magazine/' + slug, { waitUntil: 'domcontentloaded' });
    assert.equal(response.status(), 200);
    const html = await response.text();
    assert.ok(html.includes('توضیح متای آزمایشی'));
    assert.ok(html.includes('rel="canonical"'));
    assert.ok(html.includes('application/ld+json'));
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    await page.waitForFunction(() => document.title === 'عنوان سئوی آزمایشی');
    assert.equal(await page.locator('link[rel="canonical"]').count(), 1);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), base + '/magazine/' + slug);
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), 'توضیح متای آزمایشی');
    assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/);
    assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), 'عنوان اشتراک آزمایشی');
    await page.getByRole('img', { name: 'تصویر خودروی آزمایشی', exact: true }).first().waitFor();
    await page.waitForFunction(() => [...document.images].some(img => img.alt === 'تصویر خودروی آزمایشی' && img.naturalWidth > 0));
    const data = await page.locator('#content-json-ld').evaluate(el => JSON.parse(el.textContent));
    assert.equal(data[0]['@type'], 'Article');
    assert.equal(data[0].headline, title);
  });
  await step('mobile edit can replace cover, clear SEO and save unchecked flags', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '/dashboard/admin/magazine', { waitUntil: 'domcontentloaded' });
    await row().getByRole('button', { name: 'ویرایش', exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await form().locator('[name="meta_title"]').fill('');
    await form().locator('[name="meta_description"]').fill('');
    await form().locator('[name="canonical_url"]').fill('');
    await form().locator('[name="robots_noindex"]').uncheck();
    await form().locator('[name="robots_nofollow"]').uncheck();
    await form().locator('[name="cover_image"]').setInputFiles('public/images/body-types-premium.webp');
    await page.screenshot({ path: 'artifacts/browser-audit/content-seo-mobile.png', fullPage: true });
    const saved = await save('articles', 'PATCH');
    assert.notEqual(saved.cover_image, article.cover_image);
    assert.equal(saved.social_image, article.social_image);
    assert.equal(saved.robots_noindex, false);
    const response = await page.request.get(api + '/content/seo/?path=/magazine/' + slug);
    const seo = await response.json();
    assert.equal(seo.title, title);
    assert.equal(seo.description, 'خلاصهٔ مقالهٔ آزمایشی');
    assert.equal(seo.canonical, '/magazine/' + slug);
    assert.equal(seo.robots, 'index, follow');
  });
  await step('unpublishing hides public detail and SEO', async () => {
    await row().getByRole('button', { name: 'ویرایش', exact: true }).click();
    await form().locator('[name="is_published"]').uncheck();
    await save('articles', 'PATCH');
    assert.equal((await page.request.get(api + '/content/articles/' + slug + '/')).status(), 404);
    assert.equal((await page.request.get(api + '/content/seo/?path=/magazine/' + slug)).status(), 404);
  });
  await step('video upload and SEO work through the content editor', async () => {
    await page.goto(base + '/dashboard/admin/content', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'ویدیوها', exact: true }).click();
    await page.getByRole('button', { name: 'ایجاد مورد جدید', exact: true }).click();
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
      const stream = canvas.captureStream(10), chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const done = new Promise(resolve => { recorder.ondataavailable = event => chunks.push(event.data); recorder.onstop = resolve; });
      recorder.start();
      for (let i = 0; i < 6; i++) { canvas.getContext('2d').fillRect(i * 10, 0, 40, 40); await new Promise(resolve => setTimeout(resolve, 100)); }
      recorder.stop(); await done; stream.getTracks().forEach(track => track.stop());
      return [...new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())];
    });
    await form().locator('[name="title"]').fill('ویدیوی آزمایشی ' + stamp);
    await form().locator('[name="slug"]').fill(slug);
    await form().locator('[name="description"]').fill('توضیح ویدیوی آزمایشی');
    await form().locator('[name="thumbnail"]').setInputFiles('public/images/body-types-premium.webp');
    await form().locator('[name="video"]').setInputFiles({ name: 'lesson.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) });
    await form().locator('[name="meta_title"]').fill('عنوان سئوی ویدیو');
    await form().locator('[name="image_alt"]').fill('تصویر ویدیوی آزمایشی');
    await form().locator('[name="is_published"]').check();
    const saved = await save('videos', 'POST');
    await page.goto(base + '/videos/' + slug, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: saved.title, exact: true }).waitFor();
    await page.waitForFunction(() => document.title === 'عنوان سئوی ویدیو');
    const json = await page.locator('#content-json-ld').evaluate(el => JSON.parse(el.textContent));
    assert.equal(json[0]['@type'], 'VideoObject');
    assert.ok(json[0].contentUrl.endsWith('.webm'));
    const media = await page.request.get(json[0].contentUrl);
    assert.equal(media.status(), 200); assert.ok((await media.body()).length > 100);
  });
  assert.deepEqual(errors, []);
} finally {
  if (headers) for (const [kind, id] of created) {
    // Editors intentionally do not expose DELETE. Keep fixtures unpublished;
    // database cleanup can remove this script's seo-browser-* fixtures separately.
    const response = await page.request.patch(`${api}/operations/${kind}/${id}/`, { headers, data: { is_published: false } });
    results.push({ name: `unpublish fixture ${kind}/${id}`, passed: response.status() === 200 });
  }
  await writeFile('artifacts/browser-audit/content-seo-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
