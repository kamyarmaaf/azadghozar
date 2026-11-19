import { pathToFileURL } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ headless:true, executablePath:process.env.BROWSER_EXECUTABLE });
const base=process.env.BROWSER_BASE_URL || 'http://localhost:3001', api='http://localhost:8001/api/v1';
assert.ok(['http://localhost:3001', 'http://localhost:3002'].includes(base), 'Real mutation tests require an isolated frontend');
const previous = process.env.BROWSER_RESUME ? JSON.parse(await readFile('artifacts/browser-audit/flow-results.json','utf8')) : null;
const results=previous ? previous.results.filter(result=>result.passed) : [], errors=[]; let activePage;
let listingId=previous?.listingId;
const model=listingId ? (await (await fetch(api+`/catalog/listings/${listingId}/`)).json()).model_name : 'کمری مرورگر '+Date.now();
async function step(name, action) { if (previous && results.some(result=>result.name===name && result.passed)) return; try { const details=await action(); results.push({name,passed:true,details}); console.log('PASS '+name); } catch(error) { results.push({name,passed:false,error:error.message}); if(activePage) { await activePage.screenshot({path:'artifacts/browser-audit/flow-failure.png',fullPage:true}); console.log((await activePage.locator('main').first().innerText()).slice(-5000)); } throw error; } finally { await writeFile('artifacts/browser-audit/flow-results.json',JSON.stringify({results,errors,listingId},null,2)); } }
async function login(role,width=1440) { const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'}); const page=await context.newPage(); page.setDefaultTimeout(90000); page.on('pageerror',e=>errors.push({role,error:e.message,stack:e.stack})); activePage=page; const configuration=page.waitForResponse(response=>response.url().includes('/operations/public/'),{timeout:90000}); await page.goto(base+'/login',{waitUntil:'networkidle',timeout:90000}); assert.equal(new URL((await configuration).url()).origin,'http://localhost:8001','Must use isolated API before fixture login'); await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-'+role); await page.getByLabel('رمز عبور',{exact:true}).fill('Browser-Fixture-2026!'); await page.getByRole('button',{name:'ورود به حساب کاربری',exact:true}).click(); await page.waitForURL('**/dashboard/**',{timeout:60000}); return page; }
async function pick(page,placeholder,value) { await page.getByRole('combobox').filter({hasText:new RegExp('^'+placeholder+'$')}).click(); await page.getByRole('option',{name:value,exact:true}).click(); }
async function fill(page,label,value) { await page.locator('label').filter({hasText:label}).first().locator('..').locator('input').fill(value); }
try {
 const seller=await login('seller');
 await step('seller creates a real pending listing through the four-step form',async()=>{
  activePage=seller; await seller.goto(base+'/sell',{waitUntil:'networkidle'});
  await pick(seller,'انتخاب برند','تویوتا آزمایشی'); await seller.getByPlaceholder('مثلا: کلاس E').fill(model);
  await pick(seller,'انتخاب سال','۲۰۲۴'); await pick(seller,'انتخاب نوع پلاک','پلاک ملی');
  await seller.getByPlaceholder('مثلا: هرمزگان').fill('تهران'); await seller.getByPlaceholder('مثلا: بندرعباس').fill('تهران');
  await pick(seller,'انتخاب رنگ','سفید'); await pick(seller,'انتخاب نوع بدنه','سدان');
  await seller.getByRole('button',{name:'مرحله بعد',exact:true}).click();
  await pick(seller,'انتخاب گیربکس','اتوماتیک'); await pick(seller,'انتخاب سوخت','بنزینی'); await pick(seller,'انتخاب سیستم','جلو');
  await seller.getByRole('button',{name:'مرحله بعد',exact:true}).click();
  await seller.getByPlaceholder('مثلا: ۱۵۰۰۰').fill('12000');
  await pick(seller,'انتخاب وضعیت','کارکرده تمیز'); await pick(seller,'انتخاب وضعیت بدنه','بدون رنگ'); await pick(seller,'انتخاب وضعیت شاسی','سالم و پلمپ'); await pick(seller,'انتخاب وضعیت موتور','سالم'); await pick(seller,'انتخاب وضعیت سند','سند به نام فروشنده');
  await seller.locator('main textarea').fill('آگهی آزمایشی تست یکپارچه مرورگر'); await seller.getByRole('button',{name:'مرحله بعد',exact:true}).click();
  await seller.getByPlaceholder('مثلا: ۱۲,۵۰۰,۰۰۰,۰۰۰').fill('5200000000');
  const buffer=await readFile('public/images/body-types-premium.webp');
  await seller.locator('input[type=file][multiple]').setInputFiles(Array.from({length:5},(_,i)=>({name:`car-${i}.webp`,mimeType:'image/webp',buffer})));
  const submit=seller.locator('main').getByRole('button',{name:'ثبت آگهی',exact:true}); await submit.waitFor();
  await seller.waitForFunction(()=>!document.querySelector('main')?.textContent.includes('در حال فشرده‌سازی تصاویر'));
  const created=seller.waitForResponse(r=>r.url()===api+'/catalog/listings/' && r.request().method()==='POST'); await submit.click();
  const response=await created; assert.equal(response.status(),201); const data=await response.json(); listingId=data.id;
  assert.equal(data.status,'pending'); return {listingId};
 });
 const admin=await login('admin');
 await step('admin approves the submitted listing through the real moderation menu',async()=>{
  activePage=admin; await admin.getByRole('tab',{name:'آگهی‌ها',exact:true}).click();
  await admin.getByRole('button',{name:new RegExp('انتخاب نوع تأیید.*'+model)}).click();
  const approved=admin.waitForResponse(r=>r.url().endsWith(`/listings/${listingId}/approve/`));
  await admin.getByRole('menuitem',{name:'آگهی عادی',exact:true}).click(); assert.equal((await approved).status(),200);
 });
 const buyer=await login('buyer',390);
 await step('published listing renders on mobile and favorite persists after reload',async()=>{
  activePage=buyer; await buyer.goto(base+`/cars/${listingId}`,{waitUntil:'networkidle'}); await buyer.getByRole('heading',{name:new RegExp(model)}).waitFor();
  const saved=buyer.waitForResponse(r=>r.url().includes('/catalog/favorites/') && r.request().method()==='POST');
  await buyer.locator('main').getByRole('button',{name:'افزودن به علاقه‌مندی',exact:true}).first().click(); assert.equal((await saved).status(),201);
  await buyer.reload({waitUntil:'networkidle'}); await buyer.locator('main').getByRole('button',{name:'حذف از علاقه‌مندی',exact:true}).first().waitFor();
  assert.equal(await buyer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
  await buyer.screenshot({path:'artifacts/browser-audit/buyer-detail-mobile.png',fullPage:true});
 });
 await step('comparison survives reload in this tab session',async()=>{
  await buyer.locator('main').getByRole('button',{name:'مقایسه',exact:true}).first().click(); await buyer.goto(base+'/compare',{waitUntil:'networkidle'});
  await buyer.getByText(model,{exact:false}).first().waitFor(); await buyer.reload({waitUntil:'networkidle'}); await buyer.getByText(model,{exact:false}).first().waitFor();
  assert.equal(await buyer.evaluate(()=>JSON.stringify(sessionStorage).includes('azadgozar-comparison-session')),true);
 });
 await step('buyer sends a real listing message',async()=>{
  await buyer.goto(base+`/cars/${listingId}`,{waitUntil:'networkidle'}); await buyer.getByRole('button',{name:'پیام به صاحب آگهی',exact:true}).click();
  await buyer.getByRole('dialog').getByRole('textbox',{name:'متن پیام',exact:true}).fill('پیام آزمایشی مرورگر برای هماهنگی بازدید');
  const sent=buyer.waitForResponse(r=>r.url().includes('/messages/')&&r.request().method()==='POST');
  await buyer.getByRole('dialog').getByRole('button',{name:'ارسال',exact:true}).click(); assert.equal((await sent).status(),201);
  await buyer.getByRole('dialog').getByText('پیام آزمایشی مرورگر برای هماهنگی بازدید',{exact:true}).last().waitFor(); await buyer.keyboard.press('Escape');
 });
 await step('buyer books a real future visit from the mobile calendar',async()=>{
  await buyer.getByRole('button', { name: 'تاریخ بازدید', exact: true }).click();
  const calendar=buyer.getByRole('dialog', { name: 'انتخاب تاریخ بازدید' });
  await calendar.locator('button.group\\/day:not([disabled])').last().click();
  await calendar.waitFor({ state: 'hidden' });
  const slot=buyer.getByRole('button',{name:/^[۰-۹]+:۰۰ - /}).filter({visible:true});
  await slot.first().waitFor(); await slot.first().click();
  await buyer.getByRole('textbox', { name: 'نام و نام خانوادگی' }).fill('خریدار آزمایشی');
  await buyer.getByRole('textbox', { name: 'شماره موبایل' }).fill('09120000092');
  const visit=buyer.waitForResponse(r=>r.url().includes('/service-requests/visits/')&&r.request().method()==='POST');
  await buyer.getByRole('button',{name:'رزرو بازدید',exact:true}).click(); assert.equal((await visit).status(),201);
  await buyer.getByRole('heading',{name:'درخواست شما ثبت شد',exact:true}).waitFor();
 });
 await step('seller receives the buyer message and visit request',async()=>{
  activePage=seller; await seller.goto(base+'/dashboard/seller',{waitUntil:'networkidle'}); await seller.getByRole('tab',{name:'پیام‌ها',exact:true}).click();
  await seller.getByRole('button').filter({hasText:model}).first().click(); await seller.getByText('پیام آزمایشی مرورگر برای هماهنگی بازدید',{exact:true}).last().waitFor();
  await seller.getByRole('tab',{name:'درخواست‌های بازدید',exact:true}).click(); await seller.getByText('خریدار آزمایشی',{exact:false}).first().waitFor();
 });
 const gallery=await login('gallery');
 await step('business profile saves, reloads and matches the public directory',async()=>{
  activePage=gallery; await gallery.getByRole('tab',{name:'تنظیمات نمایشگاه',exact:true}).click();
  await gallery.getByLabel('معرفی کسب‌وکار',{exact:true}).fill('معرفی آزمایشی ذخیره‌شده از مرورگر');
  await gallery.getByRole('button',{name:'ذخیره اطلاعات کسب‌وکار',exact:true}).click(); await gallery.getByText('اطلاعات کسب‌وکار ذخیره شد.',{exact:true}).waitFor();
  await gallery.reload({waitUntil:'networkidle'}); await gallery.getByRole('tab',{name:'تنظیمات نمایشگاه',exact:true}).click();
  assert.equal(await gallery.getByLabel('معرفی کسب‌وکار',{exact:true}).inputValue(),'معرفی آزمایشی ذخیره‌شده از مرورگر');
  const response=await gallery.request.get(api+'/businesses/browser-audit-gallery/'); assert.equal(response.status(),200); assert.equal((await response.json()).description,'معرفی آزمایشی ذخیره‌شده از مرورگر');
 });
 await step('business owner adds and removes a real employee through the team panel',async()=>{
  await gallery.getByRole('tab',{name:'کارمندان',exact:true}).click(); await gallery.getByLabel('شماره موبایل کاربر',{exact:true}).fill('09120000095');
  await gallery.getByRole('button',{name:'افزودن',exact:true}).click();
  await gallery.getByRole('button',{name:/حذف دسترسی.*employee/}).click(); await gallery.getByRole('dialog').getByRole('button',{name:'حذف دسترسی',exact:true}).click(); await gallery.getByRole('dialog').waitFor({state:'hidden'});
 });
 await step('page scripts completed without runtime errors',async()=>{assert.deepEqual(errors,[]);});
} finally { await writeFile('artifacts/browser-audit/flow-results.json',JSON.stringify({results,errors,listingId},null,2)); await browser.close(); }
