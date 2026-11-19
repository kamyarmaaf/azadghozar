import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
const configResponse=await browser.newContext();const cfg=await (await configResponse.request.get('http://localhost:8000/api/v1/operations/public/')).json();await configResponse.close();
const settings={...cfg.settings,referral_inviter_points:3,referral_invitee_points:3};
const errors=[];let patches=0;
async function newPage(role,width){
 const context=await browser.newContext({viewport:{width,height:960},permissions:['clipboard-read','clipboard-write']});
 const user={id:role==='admin'?999:998,role,name:'Test '+role,display_name:'Test '+role,username:'test-'+role,phone_number:'+989120000099',first_name:'Test',last_name:role,date_joined:'2026-01-01T00:00:00Z',business_access:null,referral_code:'TEST2345',referral_credit:500000,referral_earnings:500000};
 await context.addInitScript(user=>{localStorage.setItem('azadgozar-auth',JSON.stringify({state:{currentUser:{...user,referralCode:user.referral_code},isAuthenticated:true},version:0}));localStorage.setItem('azadgozar-access-token','mock-only-token');},user);
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/v1/**',async route=>{const url=new URL(route.request().url());const path=url.pathname;let data={count:0,results:[],next:null,previous:null,unread_count:0};
 if(path.endsWith('/operations/public/'))data={...cfg,settings};
 else if(path.endsWith('/auth/me/'))data=user;
 else if(path.endsWith('/auth/referrals/points/')){const second=url.searchParams.has('cursor');data={referral_code:user.referral_code,balance:9,referral_count:2,inviter_points:settings.referral_inviter_points,invitee_points:settings.referral_invitee_points,redemption_enabled:false,next:second?null:url.origin+path+'?cursor=second',previous:second?url.origin+path:null,results:(second?[13]:[11,12]).map(id=>({id,points:3,reason:id===12?'invitee':'inviter',reason_label:id===12?'ثبت‌نام با کد دعوت':'دعوت موفق',created_at:'2026-10-19T10:00:00Z'}))};}
 else if(path.endsWith('/operations/settings/')){if(route.request().method()==='PATCH'){Object.assign(settings,route.request().postDataJSON());patches++;}data=settings;}
 else if(path.endsWith('/auth/role-changes/pending/'))data={requests:[],next:null};
 await route.fulfill({json:data});});return page;
}
try{
 for(const width of [1440,390]){const page=await newPage('buyer',width);await page.goto('http://localhost:3000/dashboard/buyer',{waitUntil:'networkidle',timeout:90000});await page.getByRole('tab',{name:'دعوت از دوستان',exact:true}).click();await page.getByText('موجودی امتیاز',{exact:true}).waitFor();assert.equal(await page.getByText('اعتبار قابل برداشت',{exact:true}).count(),0);assert.equal(await page.getByText('سطح فعلی:',{exact:false}).count(),0);assert.equal(await page.locator('[role=tabpanel] ul > li').count(),2);
 const nav=page.getByRole('navigation',{name:'صفحه‌بندی تاریخچه امتیاز'});await nav.getByRole('button',{name:'بعدی',exact:true}).click();await page.waitForTimeout(400);assert.equal(await page.locator('[role=tabpanel] ul > li').count(),1);await nav.getByRole('button',{name:'قبلی',exact:true}).click();await page.waitForTimeout(400);assert.equal(await page.locator('[role=tabpanel] ul > li').count(),2);await page.getByRole('button',{name:'کپی لینک دعوت',exact:true}).click();const clipboard=await page.evaluate(()=>navigator.clipboard.readText());assert(clipboard.includes('ref=TEST2345'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);await page.screenshot({path:`artifacts/home-reference/referral-points-${width}.png`,fullPage:true});console.log('PASS points history, pagination, invite link and layout '+width);await page.context().close();}
 const page=await newPage('admin',1440);await page.goto('http://localhost:3000/dashboard/admin',{waitUntil:'networkidle'});await page.getByRole('tab',{name:'پروفایل و تنظیمات',exact:true}).click();const form=page.getByRole('form',{name:'تنظیمات عمومی سایت'});await form.getByLabel('امتیاز دعوت‌کننده',{exact:true}).fill('7');await form.getByRole('button',{name:'ذخیره تنظیمات',exact:true}).click();await page.waitForTimeout(400);assert.equal(patches,1);assert.equal(settings.referral_inviter_points,7);console.log('PASS admin point rule save');await page.context().close();assert.deepEqual(errors,[]);
}finally{await browser.close();}
