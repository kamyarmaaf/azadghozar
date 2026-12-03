import { pathToFileURL } from 'node:url';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const fixture = JSON.parse(await readFile('../backend/artifacts/ops/business-reviews-browser.json', 'utf8'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
const base = 'http://localhost:3004', results = [], errors = [];
await mkdir('artifacts/browser-audit', { recursive: true });
const contexts = [];
async function pageFor(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }); contexts.push(context);
  await context.route('http://localhost:8000/api/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      'access-control-allow-origin': base, 'access-control-allow-headers': 'authorization,content-type,idempotency-key', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    } });
    await route.continue({ url: route.request().url().replace('localhost:8000', 'localhost:8001') });
  });
  if (role) await context.addInitScript(({ user, role }) => {
    localStorage.setItem('azadgozar-access-token', user.access);
    localStorage.setItem('azadgozar-refresh-token', user.refresh);
    localStorage.setItem('azadgozar-auth', JSON.stringify({ state: { isAuthenticated: true, currentUser: { id: user.id, name: 'آزمون '+role, role, dashboardPage: `${role}-dashboard`, avatar: 'آ' } }, version: 0 }));
  }, { user: fixture[role], role });
  const page = await context.newPage(); page.setDefaultTimeout(45_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  return page;
}
const buyer = await pageFor('buyer'), admin = await pageFor('admin'), guest = await pageFor();
try {
  for (const kind of ['gallery', 'agency']) {
    const owner = await pageFor(kind);
    const publicUrl = `${base}/${kind === 'gallery' ? 'galleries' : 'agencies'}/${fixture[kind].slug}`;
    const text = `تجربه آزمون واقعی نظرات ${kind} پاسخ‌گویی مناسب بود.`;
    const reply = `پاسخ مجموعه آزمایشی ${kind} از بازخورد شما سپاسگزاریم.`;
    const publicPanel = page => page.getByRole('region', { name: 'نظرات و امتیاز کاربران', exact: true });
    const adminPanel = () => admin.getByRole('region', { name: 'مدیریت نظرات مجموعه‌ها', exact: true });
    await buyer.goto(publicUrl, { waitUntil: 'domcontentloaded' });
    await publicPanel(buyer).getByRole('radio', { name: /۴/ }).check();
    await publicPanel(buyer).getByLabel('متن نظر').fill(text);
    await publicPanel(buyer).getByRole('button', { name: 'ثبت نظر', exact: true }).click();
    await publicPanel(buyer).getByText('نظر شما ذخیره شد و پس از بررسی مدیر نمایش داده می‌شود.', { exact: true }).waitFor();
    await guest.goto(publicUrl, { waitUntil: 'domcontentloaded' });
    await publicPanel(guest).locator('article').first().waitFor();
    assert.equal(await publicPanel(guest).getByText(text, { exact: true }).count(), 0);
    await admin.goto(base + '/dashboard/admin/reviews', { waitUntil: 'domcontentloaded' });
    let row = adminPanel().locator('article').filter({ hasText: text });
    await row.getByRole('button', { name: 'انتشار نظر', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'تأیید تغییر وضعیت' }).click();
    await adminPanel().getByText('وضعیت انتشار به‌روز شد.', { exact: true }).waitFor();
    await guest.reload({ waitUntil: 'domcontentloaded' });
    await publicPanel(guest).getByText(text, { exact: true }).waitFor();
    assert.equal(await publicPanel(guest).locator('article').count(), 12);
    await publicPanel(guest).getByRole('button', { name: 'بعدی', exact: true }).click();
    await publicPanel(guest).getByText('صفحه ۲ · ۱۴ نظر', { exact: true }).waitFor();
    assert.equal(await publicPanel(guest).locator('article').count(), 2);
    await owner.goto(base + `/dashboard/${kind}/reviews`, { waitUntil: 'domcontentloaded' });
    const companyPanel = owner.getByRole('region', { name: 'نظرات دریافت‌شده مجموعه', exact: true });
    row = companyPanel.locator('article').filter({ hasText: text });
    await row.getByRole('button', { name: 'پاسخ به نظر' }).click();
    await owner.getByRole('dialog').getByLabel('متن پاسخ').fill(reply);
    await owner.getByRole('dialog').getByRole('button', { name: 'ثبت پاسخ', exact: true }).click();
    await companyPanel.getByText('پاسخ ذخیره شد و پس از تأیید مدیر نمایش داده می‌شود.', { exact: true }).waitFor();
    await guest.reload({ waitUntil: 'domcontentloaded' });
    await publicPanel(guest).getByText(text, { exact: true }).waitFor();
    assert.equal(await publicPanel(guest).getByText(reply, { exact: true }).count(), 0);
    await adminPanel().getByLabel('فیلتر بررسی نظرات').selectOption('reply_pending');
    row = adminPanel().locator('article').filter({ hasText: text });
    await row.getByRole('button', { name: 'انتشار پاسخ', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'تأیید تغییر وضعیت' }).click();
    await adminPanel().getByText('وضعیت انتشار به‌روز شد.', { exact: true }).waitFor();
    await guest.reload({ waitUntil: 'domcontentloaded' });
    await publicPanel(guest).getByText(reply, { exact: true }).waitFor();
    await guest.setViewportSize({ width: 390, height: 844 });
    assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await publicPanel(guest).getByRole('heading', { name: 'نظرات و امتیاز کاربران' }).scrollIntoViewIfNeeded();
    await guest.screenshot({ path: `artifacts/browser-audit/business-reviews-${kind}-mobile.png` });
    await buyer.reload({ waitUntil: 'domcontentloaded' });
    await publicPanel(buyer).getByLabel('متن نظر').fill(text + ' متن ویرایش شد.');
    await publicPanel(buyer).getByRole('button', { name: 'ذخیره ویرایش نظر' }).click();
    await publicPanel(buyer).getByText('نظر شما ذخیره شد و پس از بررسی مدیر نمایش داده می‌شود.', { exact: true }).waitFor();
    await guest.reload({ waitUntil: 'domcontentloaded' });
    await publicPanel(guest).locator('article').first().waitFor();
    assert.equal(await publicPanel(guest).getByText(reply, { exact: true }).count(), 0);
    await publicPanel(buyer).getByRole('button', { name: 'حذف نظر من' }).click();
    await publicPanel(buyer).getByText('نظر شما حذف شد.', { exact: true }).waitFor();
    await owner.setViewportSize({ width: 390, height: 844 });
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    results.push({ kind, create: true, moderation: true, reply: true, replyModeration: true, pagination: true, edit: true, delete: true, mobile: true, passed: true });
    console.log(`PASS ${kind} review lifecycle`);
  }
  assert.deepEqual(errors, []);
} catch (error) {
  for (const [label, page] of [['buyer', buyer], ['admin', admin], ['guest', guest]]) {
    await page.screenshot({ path: `artifacts/browser-audit/business-reviews-${label}-failure.png`, fullPage: true });
    console.error(label + ': ' + (await page.locator('body').innerText()).slice(-3200));
  }
  throw error;
} finally {
  await writeFile('artifacts/browser-audit/business-reviews-results.json', JSON.stringify({ results, errors }, null, 2));
  await Promise.all(contexts.map(context => context.close()));
  await browser.close();
}
