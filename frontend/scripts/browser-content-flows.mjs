import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
const base = 'http://localhost:3001', api = 'http://localhost:8001/api/v1';
const stamp = Date.now();
const articleTitle = 'مقاله آزمایشی مدیریت ' + stamp;
const articleSlug = 'browser-content-' + stamp;
const question = 'سؤال آزمایشی مدیریت ' + stamp;
const videoTitle = 'ویدیوی آزمایشی مدیریت ' + stamp;
const bannerTitle = 'بنر آزمایشی مدیریت ' + stamp;
const results = [], errors = [];
const image = 'public/images/body-types-premium.webp';
let originalSettings, headers;
page.on('pageerror', error => errors.push(error.message));
await mkdir('artifacts/browser-audit', { recursive: true });
async function step(name, run) {
  try { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, error: error.message }); await page.screenshot({ path: 'artifacts/browser-audit/content-failure.png', fullPage: true }); throw error; }
  finally { await writeFile('artifacts/browser-audit/content-results.json', JSON.stringify({ results, errors }, null, 2)); }
}
const form = () => page.getByRole('form', { name: 'فرم مدیریت محتوا', exact: true });
const row = title => page.locator('div.divide-y > div').filter({ hasText: title });
async function choose(label) { await page.getByRole('button', { name: label, exact: true }).click(); await page.getByRole('button', { name: 'ایجاد مورد جدید', exact: true }).waitFor({ state: 'visible' }); }
async function create() { await page.getByRole('button', { name: 'ایجاد مورد جدید', exact: true }).click(); await form().waitFor(); }
async function save(kind, method) {
  const response = page.waitForResponse(response => response.url().includes('/operations/' + kind + '/') && response.request().method() === method);
  await form().getByRole('button', { name: 'ذخیره', exact: true }).click();
  const result = await response; assert.equal(result.status(), method === 'POST' ? 201 : 200, await result.text());
  await form().waitFor({ state: 'hidden' }); return result.json();
}
try {
  await page.goto(base + '/login', { waitUntil: 'networkidle' });
  await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-admin');
  await page.getByLabel('رمز عبور', { exact: true }).fill('Browser-Fixture-2026!');
  await page.getByRole('button', { name: 'ورود به حساب کاربری', exact: true }).click(); await page.waitForURL('**/dashboard/admin');
  const token = await page.evaluate(() => localStorage.getItem('azadgozar-access-token')); headers = { Authorization: 'Bearer ' + token };
  const initial = await page.request.get(api + '/operations/settings/', { headers }); assert.equal(initial.status(), 200); originalSettings = await initial.json();
  await step('content list recovers from a load error without reporting an empty list', async () => {
    await page.route('**/operations/articles/?*', route => route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی دریافت محتوا' } }));
    await page.getByRole('tab', { name: 'مدیریت محتوا', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی' }).waitFor();
    assert.equal(await page.getByText('موردی ثبت نشده است.', { exact: true }).count(), 0);
    await page.unroute('**/operations/articles/?*');
    await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    await create();
  });
  let article;
  await step('article draft uploads a cover, preserves input after failure and remains private', async () => {
    await form().locator('[name="title"]').fill(articleTitle);
    await form().locator('[name="slug"]').fill(articleSlug);
    await form().locator('[name="summary"]').fill('خلاصه مقاله آزمایشی در محیط مجزای تست');
    await form().getByRole('button', { name: 'کد متن', exact: true }).click();
    await form().getByLabel('کد متن مقاله', { exact: true }).fill('## گزارش آزمایشی\nمتن این مقاله فقط برای آزمون پنل ثبت شده است.');
    await form().locator('[name="cover_image"]').setInputFiles(image);
    await page.route('**/operations/articles/', route => route.request().method() === 'POST' ? route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ذخیره محتوا' } }) : route.continue());
    await form().getByRole('button', { name: 'ذخیره', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی ذخیره' }).waitFor();
    assert.equal(await form().locator('[name="title"]').inputValue(), articleTitle);
    assert.equal(await form().locator('[name="cover_image"]').evaluate(input => input.files.length), 1);
    await page.unroute('**/operations/articles/');
    article = await save('articles', 'POST'); assert.equal(article.is_published, false);
    assert.equal((await page.request.get(api + '/content/articles/' + articleSlug + '/')).status(), 404);
  });
  await step('publishing and editing an article retains its uploaded cover and updates the public detail', async () => {
    await row(articleTitle).getByRole('button', { name: 'ویرایش', exact: true }).click();
    await form().locator('[name="is_published"]').check();
    const published = await save('articles', 'PATCH'); assert.equal(published.cover_image, article.cover_image);
    const response = await page.request.get(api + '/content/articles/' + articleSlug + '/'); assert.equal(response.status(), 200);
    const articlePage = await context.newPage(); articlePage.on('pageerror', error => errors.push(error.message));
    await articlePage.goto(base + '/magazine/' + articleSlug, { waitUntil: 'networkidle' });
    await articlePage.getByRole('heading', { name: articleTitle, exact: true }).waitFor();
    await articlePage.close();
    assert.equal((await response.json()).title, articleTitle);
    await row(articleTitle).getByRole('button', { name: 'ویرایش', exact: true }).click();
    await form().locator('[name="summary"]').fill('خلاصه ویرایش‌شده آزمایشی');
    const edited = await save('articles', 'PATCH'); assert.equal(edited.cover_image, article.cover_image);
    assert.equal((await (await page.request.get(api + '/content/articles/' + articleSlug + '/')).json()).summary, 'خلاصه ویرایش‌شده آزمایشی');
  });
  await step('FAQ pagination reuses the schema and published answers appear in the public API', async () => {
    for (let i = 0; i < 21; i++) {
      const response = await page.request.post(api + '/operations/faqs/', { headers, data: { question: 'Pagination fixture ' + stamp + '-' + i, answer: 'Fixture', category: 'general', is_published: false } }); assert.equal(response.status(), 201);
    }
    let schemas = 0; const listener = request => { if (request.method() === 'OPTIONS' && request.url().includes('/operations/faqs/')) schemas++; }; page.on('request', listener);
    await choose('پرسش‌های متداول'); await page.getByRole('button', { name: 'بعدی', exact: true }).click();
    await page.getByText('صفحه ۲', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'قبلی', exact: true }).click(); await page.getByText('صفحه ۱', { exact: false }).waitFor();
    assert.equal(schemas, 1); page.off('request', listener);
    await create(); await form().locator('[name="question"]').fill(question); await form().locator('[name="answer"]').fill('پاسخ آزمایشی منتشرشده'); await form().locator('[name="is_published"]').check();
    const saved = await save('faqs', 'POST');
    const response = await page.request.get(api + '/content/faqs/?q=' + encodeURIComponent(question));
    assert.equal((await response.json()).results.some(item => item.id === saved.id), true);
  });
  await step('a real recorded WebM video and thumbnail upload and publish successfully', async () => {
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
      const paint = canvas.getContext('2d'); const stream = canvas.captureStream(10); const chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const done = new Promise(resolve => { recorder.ondataavailable = event => chunks.push(event.data); recorder.onstop = resolve; });
      recorder.start();
      for (let i = 0; i < 6; i++) { paint.fillStyle = i % 2 ? '#183B56' : '#d9c299'; paint.fillRect(0, 0, 160, 90); await new Promise(resolve => setTimeout(resolve, 100)); }
      recorder.stop(); await done; stream.getTracks().forEach(track => track.stop());
      return Array.from(new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer()));
    });
    await choose('ویدیوها'); await create();
    await form().locator('[name="title"]').fill(videoTitle); await form().locator('[name="slug"]').fill('browser-video-' + stamp);
    await form().locator('[name="thumbnail"]').setInputFiles(image);
    await form().locator('[name="video"]').setInputFiles({ name: 'browser-video.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) });
    await form().locator('[name="is_published"]').check();
    const saved = await save('videos', 'POST');
    const response = await page.request.get(api + '/content/videos/' + saved.slug + '/'); assert.equal(response.status(), 200);
    const publicVideo = await response.json(); assert.equal(publicVideo.title, videoTitle);
    const media = await page.request.get(new URL(publicVideo.video_url, api).href); assert.equal(media.status(), 200); assert.ok((await media.body()).length > 100);
  });
  const visitor = await context.newPage(); visitor.on('pageerror', error => errors.push(error.message));
  await visitor.goto(base + '/', { waitUntil: 'networkidle' });
  await step('published banner reaches an already-open homepage through configuration invalidation', async () => {
    await choose('بنرهای صفحه اصلی'); await create();
    await form().locator('[name="title"]').fill(bannerTitle); await form().locator('[name="image"]').setInputFiles(image);
    await form().locator('[name="target_path"]').fill('/cars?browser=' + stamp); await form().locator('[name="is_published"]').check();
    const refreshed = visitor.waitForResponse(response => response.url().includes('/operations/public/'));
    const saved = await save('banners', 'POST'); const config = await (await refreshed).json();
    assert.equal(config.banners.some(item => item.id === saved.id && item.target_path.includes(String(stamp))), true);
    const link = visitor.getByRole('link', { name: bannerTitle, exact: true }); await link.waitFor({ timeout: 60000 });
    assert.equal(await link.getAttribute('href'), '/cars?browser=' + stamp);
  });
  await step('settings retry, duplicate-submit protection and cross-tab footer updates work with the real API', async () => {
    await page.route('**/operations/settings/', route => route.request().method() === 'GET' ? route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی دریافت تنظیمات' } }) : route.continue());
    await page.getByRole('tab', { name: 'پروفایل و تنظیمات', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی دریافت تنظیمات' }).waitFor(); await page.unroute('**/operations/settings/');
    await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
    const settings = page.getByRole('form', { name: 'تنظیمات عمومی سایت', exact: true });
    await settings.getByLabel('نام سایت', { exact: true }).fill('آزادگذر آزمایشی ' + stamp);
    await settings.getByLabel('اطلاعیه عمومی', { exact: true }).fill('اطلاعیه آزمایشی ' + stamp);
    await settings.getByLabel('تلفن پشتیبانی', { exact: true }).fill('02188776655');
    await settings.getByLabel('ایمیل پشتیبانی', { exact: true }).fill('browser-test@example.com');
    await settings.getByLabel('پذیرش عضویت خبرنامه', { exact: true }).uncheck();
    await page.route('**/operations/settings/', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 503, json: { detail: 'خطای آزمایشی ذخیره تنظیمات' } }) : route.continue());
    await settings.getByRole('button', { name: 'ذخیره تنظیمات', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'خطای آزمایشی ذخیره تنظیمات' }).waitFor();
    assert.equal(await settings.getByLabel('نام سایت', { exact: true }).inputValue(), 'آزادگذر آزمایشی ' + stamp);
    await page.unroute('**/operations/settings/');
    let patches = 0; const listener = request => { if (request.method() === 'PATCH' && request.url().includes('/operations/settings/')) patches++; }; page.on('request', listener);
    const saved = page.waitForResponse(response => response.url().includes('/operations/settings/') && response.request().method() === 'PATCH');
    await settings.getByRole('button', { name: 'ذخیره تنظیمات', exact: true }).evaluate(button => { button.click(); button.click(); }); assert.equal((await saved).status(), 200);
    await page.getByText('تنظیمات ذخیره شد.', { exact: true }).waitFor(); page.off('request', listener); assert.equal(patches, 1);
    const footer = visitor.getByRole('contentinfo'); await footer.getByText('اطلاعیه آزمایشی ' + stamp, { exact: true }).waitFor();
    await footer.getByRole('heading', { name: 'آزادگذر آزمایشی ' + stamp, exact: true }).waitFor(); assert.equal(await footer.getByLabel('ایمیل خبرنامه').count(), 0);
    assert.equal(await footer.getByRole('link', { name: 'browser-test@example.com', exact: true }).getAttribute('href'), 'mailto:browser-test@example.com');
    await page.reload({ waitUntil: 'networkidle' }); await page.getByRole('tab', { name: 'پروفایل و تنظیمات', exact: true }).click();
    assert.equal(await page.getByRole('form', { name: 'تنظیمات عمومی سایت', exact: true }).getByLabel('نام سایت', { exact: true }).inputValue(), 'آزادگذر آزمایشی ' + stamp);
  });
  await step('content editor and settings fit mobile and an article can be unpublished', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole('tab', { name: 'مدیریت محتوا', exact: true }).click();
    await row(articleTitle).getByRole('button', { name: 'ویرایش', exact: true }).click(); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: 'artifacts/browser-audit/content-editor-mobile.png', fullPage: true });
    await form().locator('[name="is_published"]').uncheck(); await save('articles', 'PATCH');
    assert.equal((await page.request.get(api + '/content/articles/' + articleSlug + '/')).status(), 404);
    await page.getByRole('tab', { name: 'پروفایل و تنظیمات', exact: true }).click(); await page.getByRole('form', { name: 'تنظیمات عمومی سایت', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: 'artifacts/browser-audit/settings-mobile.png', fullPage: true });
  });
  assert.deepEqual(errors, []);
} finally {
  if (originalSettings && headers) {
    const restored = await page.request.patch(api + '/operations/settings/', { headers, data: originalSettings });
    assert.equal(restored.status(), 200, 'Could not restore isolated test settings');
  }
  await writeFile('artifacts/browser-audit/content-results.json', JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
