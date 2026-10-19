import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
const admin={id:999999,role:'admin',name:'Test admin',display_name:'Test admin',username:'test-admin',phone_number:'+989120000099',first_name:'Test',last_name:'Admin',date_joined:'2026-01-01T00:00:00Z',business_access:null};
try {
const context=await browser.newContext({viewport:{width:1440,height:960}});
await context.addInitScript(admin=>{localStorage.setItem('azadgozar-auth',JSON.stringify({state:{currentUser:admin,isAuthenticated:true},version:0}));localStorage.setItem('azadgozar-access-token','mock-only-token');},admin);
const publicResponse=await context.request.get('http://localhost:8000/api/v1/operations/public/');const publicConfig=await publicResponse.json();
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const calls=[];const failures=[];let slowRole=false,slowListing=false,releaseRole,releaseListing;let roleHeld,listingHeld;
page.on('requestfailed',r=>failures.push(r.url()));
await page.route('**/api/v1/**',async route=>{const url=new URL(route.request().url());const path=url.pathname;calls.push(path+url.search);
let data={results:[],next:null,previous:null,count:0};
if(path.endsWith('/operations/public/'))data=publicConfig;
else if(path.endsWith('/auth/me/'))data=admin;
else if(path.includes('/auth/admin/users/')){const second=url.searchParams.get('cursor')==='second';const base=url.origin+path;const suffix=url.searchParams.get('role')?'&role='+url.searchParams.get('role'):'';data={results:Array.from({length:20},(_,i)=>({id:(second?20:0)+i+1,display_name:'User '+((second?20:0)+i+1),phone_number:'+989120000000',role:'buyer',is_active:true,date_joined:'2026-01-01T00:00:00Z'})),next:second?null:base+'?cursor=second'+suffix,previous:second?base+'?cursor=first'+suffix:null};}
else if(path.endsWith('/auth/role-changes/pending/')){if(slowRole){roleHeld=new Promise(resolve=>releaseRole=resolve);await roleHeld;}data={requests:[],next:null};}
else if(path.endsWith('/catalog/listings/pending-queue/')){if(slowListing){listingHeld=new Promise(resolve=>releaseListing=resolve);await listingHeld;}data={results:[{id:1,brand_name:'TestCar',model_name:'Preview',production_year:2025,price:1000000000,created_at:'2026-01-01T00:00:00Z'}],next:null,previous:null};}
try{await route.fulfill({json:data});}catch{}
});
await page.goto('http://localhost:3000/dashboard/admin',{waitUntil:'networkidle',timeout:90000});
await page.getByText('TestCar Preview',{exact:false}).first().waitFor();
assert.equal(calls.filter(x=>x.includes('/role-changes/pending/')).length,0);console.log('PASS dashboard preview, no inactive role request');
await page.getByRole('tab',{name:'کاربران',exact:true}).click();const table=page.locator('table');await table.getByText('User 1',{exact:true}).waitFor();assert.equal(await table.locator('tbody tr').count(),20);
const nav=page.getByRole('navigation',{name:'صفحه‌بندی کاربران'});await nav.getByRole('button',{name:'بعدی',exact:true}).click();await table.getByText('User 21',{exact:true}).waitFor();assert.equal(await table.locator('tbody tr').count(),20);assert.equal(await table.getByText('User 1',{exact:true}).count(),0);
await nav.getByRole('button',{name:'قبلی',exact:true}).click();await table.getByText('User 1',{exact:true}).waitFor();await page.getByLabel('فیلتر نقش').selectOption('buyer');await table.getByText('User 1',{exact:true}).waitFor();await page.waitForTimeout(400);await nav.getByRole('button',{name:'بعدی',exact:true}).click();await table.getByText('User 21',{exact:true}).waitFor();assert(calls.at(-1).includes('role=buyer'));console.log('PASS 20 bounded rows, next/previous and server filters');
slowRole=true;await page.getByRole('tab',{name:'درخواست نقش',exact:true}).click();await page.waitForTimeout(400);assert(releaseRole);await page.getByRole('tab',{name:'کاربران',exact:true}).click();releaseRole();await page.waitForTimeout(300);assert(failures.some(u=>u.includes('/role-changes/pending/')));console.log('PASS role request aborted on tab exit');
slowListing=true;await page.getByRole('tab',{name:'آگهی‌ها',exact:true}).click();await page.waitForTimeout(400);assert(releaseListing);await page.getByRole('tab',{name:'کاربران',exact:true}).click();releaseListing();await page.waitForTimeout(300);assert(failures.some(u=>u.includes('/pending-queue/')));console.log('PASS listing request aborted on tab exit');
slowRole=false;slowListing=false;await page.getByRole('tab',{name:'داشبورد',exact:true}).click();await page.getByText('TestCar Preview',{exact:false}).first().waitFor();console.log('PASS dashboard preview restored');
await page.setViewportSize({width:390,height:900});await page.getByRole('tab',{name:'کاربران',exact:true}).click();await table.getByText('User 1',{exact:true}).waitFor();await nav.screenshot({path:'artifacts/home-reference/admin-users-pagination-mobile.png'});assert.deepEqual(errors,[]);console.log('PASS mobile pagination');
}finally{await browser.close();}
