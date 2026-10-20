import { pathToFileURL } from 'node:url';
import { readFile,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
const page=await context.newPage(); page.setDefaultTimeout(90000); const results=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
const base=process.env.BROWSER_BASE_URL || 'http://localhost:3001', api='http://localhost:8001/api/v1';
assert.ok(['http://localhost:3001', 'http://localhost:3002'].includes(base), 'Real mutation tests require an isolated frontend');
const profileName='تست مرورگر '+Date.now();
const {listingId}=JSON.parse(await readFile('artifacts/browser-audit/flow-results.json','utf8'));
const vehicle=await (await fetch(api+`/catalog/listings/${listingId}/`)).json();
async function step(name,fn){try{await fn();results.push({name,passed:true});console.log('PASS '+name);}catch(error){results.push({name,passed:false,error:error.message});await page.screenshot({path:'artifacts/browser-audit/account-failure.png',fullPage:true});throw error;}finally{await writeFile('artifacts/browser-audit/account-results.json',JSON.stringify({results,errors},null,2));}}
try{
 const configuration=page.waitForResponse(response=>response.url().includes('/operations/public/'),{timeout:90000}); await page.goto(base+'/login',{waitUntil:'networkidle',timeout:90000});assert.equal(new URL((await configuration).url()).origin,'http://localhost:8001','Must use isolated API before fixture login');await page.getByLabel('شماره موبایل یا نام کاربری').fill('browser-audit-buyer');await page.getByLabel('رمز عبور',{exact:true}).fill('Browser-Fixture-2026!');await page.getByRole('button',{name:'ورود به حساب کاربری',exact:true}).click();await page.waitForURL('**/dashboard/buyer');
 await step('search requests real matching listings and survives refresh',async()=>{
  await page.goto(base+'/cars',{waitUntil:'networkidle'});const response=page.waitForResponse(r=>r.url().includes('/catalog/listings/')&&decodeURIComponent(r.url()).includes('q=')&&r.request().method()==='GET');
  await page.getByLabel('جست‌وجوی آگهی',{exact:true}).fill(vehicle.model_name); const data=await(await response).json();assert.equal(data.results.some(row=>row.id===listingId),true);
  await page.getByRole('heading',{name:new RegExp(vehicle.model_name)}).first().waitFor();await page.reload({waitUntil:'networkidle'});assert.equal(await page.getByLabel('جست‌وجوی آگهی',{exact:true}).inputValue(),vehicle.model_name);
 });
 await step('buyer cannot open the admin panel or request its private data',async()=>{
  let requests=0;const listener=request=>{if(/pending-queue|admin-users/.test(request.url()))requests++;};page.on('request',listener);
  await page.goto(base+'/dashboard/admin',{waitUntil:'networkidle'});await page.getByText('این پنل برای نقش حساب شما در دسترس نیست.',{exact:true}).waitFor();assert.equal(requests,0);page.off('request',listener);
 });
 await step('personal profile and photo save and persist after reload',async()=>{
  await page.goto(base+'/dashboard/buyer',{waitUntil:'networkidle'});await page.getByRole('tab',{name:'تنظیمات',exact:true}).click();
  await page.getByLabel('نام',{exact:true}).fill(profileName);const saved=page.waitForResponse(r=>r.url().includes('/auth/me/')&&r.request().method()==='PATCH');
  await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();assert.equal((await saved).status(),200);
  const uploaded=page.waitForResponse(r=>r.url().includes('/auth/me/')&&r.request().method()==='PATCH');
  await page.getByLabel('انتخاب عکس پروفایل',{exact:true}).setInputFiles({name:'browser-profile.webp',mimeType:'image/webp',buffer:await readFile('public/images/body-types-premium.webp')});
  const response=await uploaded;assert.equal(response.status(),200);const photo=(await response.json()).profile_photo;
  await page.reload({waitUntil:'networkidle'});await page.getByRole('tab',{name:'تنظیمات',exact:true}).click();assert.equal(await page.getByLabel('نام',{exact:true}).inputValue(),profileName);
  await page.getByRole('img',{name:'عکس پروفایل شخصی',exact:true}).waitFor();assert.equal(await page.getByRole('img',{name:'عکس پروفایل شخصی',exact:true}).getAttribute('src'),new URL(photo,api).href);
  await page.screenshot({path:'artifacts/browser-audit/profile-desktop.png',fullPage:true});
 });
 await step('logout clears tokens and protected profile content',async()=>{
  await page.locator('header').getByRole('button').filter({hasText:/buyer/}).click();await page.getByRole('menuitem',{name:'خروج از حساب',exact:true}).click();
  await page.getByText('برای مشاهده پنل وارد حساب کاربری شوید.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>localStorage.getItem('azadgozar-access-token')),null);assert.equal(await page.evaluate(()=>localStorage.getItem('azadgozar-refresh-token')),null);
 });
 await step('mobile search preserves real results without horizontal overflow',async()=>{
  await page.setViewportSize({width:390,height:900});await page.goto(base+'/cars',{waitUntil:'networkidle'});await page.getByLabel('جست‌وجوی آگهی',{exact:true}).fill(vehicle.model_name);await page.getByRole('heading',{name:new RegExp(vehicle.model_name)}).first().waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);await page.screenshot({path:'artifacts/browser-audit/search-mobile.png',fullPage:true});
 });
 assert.deepEqual(errors,[]);
}finally{await writeFile('artifacts/browser-audit/account-results.json',JSON.stringify({results,errors},null,2));await browser.close();}
