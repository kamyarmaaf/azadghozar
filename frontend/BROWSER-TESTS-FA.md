# آزمون واقعی مرورگر

سه اسکریپت این پوشه از Playwright و Chrome مستقل استفاده می‌کنند؛ نشست مرورگر کاربر را باز یا تغییر نمی‌دهند.

- `npm run test:browser:public`: مسیرهای عمومی روی عرض‌های ۱۴۴۰، ۳۹۰، ۷۶۸ و ۳۲۰؛ خطای JavaScript، پاسخ HTTP، landmark اصلی و عرض واقعی صفحه بررسی می‌شود. تصاویر و JSON در `artifacts/browser-audit/` ذخیره می‌شوند. پاسخ 404 اطلاعات منتشرنشده تماس با ما ثبت می‌شود و به‌عنوان وضعیت محتوایی شناخته می‌شود.
- `npm run test:browser:flows`: ورود فروشنده، ثبت چهارمرحله‌ای آگهی با پنج تصویر، تأیید مدیر، علاقه‌مندی، مقایسه، پیام، بازدید، پروفایل کسب‌وکار و اعضا را از رابط واقعی اجرا می‌کند.
- `npm run test:browser:account`: جست‌وجو، نگهداری فیلتر، کنترل دسترسی مدیر، پروفایل و عکس، خروج و جست‌وجوی موبایل را بررسی می‌کند.

## پیش‌نیاز

ماژول Playwright باید نصب باشد یا مسیر `index.mjs` آن در متغیر محیطی `PLAYWRIGHT_MODULE` مشخص شود. `BROWSER_EXECUTABLE` مسیر Chrome موجود است. نصب مرورگر جدید الزامی نیست.

تست عمومی به‌طور پیش‌فرض سایت `http://localhost:3000` را می‌خواند؛ `BROWSER_BASE_URL` آن را تغییر می‌دهد. تست‌های حساب و فرایندها فقط برای فرانت‌اند آزمایشی پورت 3001 و API آزمایشی پورت 8001 نوشته شده‌اند.

## آماده‌سازی داده‌های جداگانه

از ریشه پروژه و با ایمیج تست موجود:

```powershell
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml -f compose.browser-test.yaml up -d --no-build backend
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml -f compose.browser-test.yaml exec -T backend python manage.py migrate --noinput
Get-Content backend/tests/browser_seed.py -Raw | docker compose -p karvo-test -f compose.yaml -f compose.test.yaml -f compose.browser-test.yaml exec -T backend python manage.py shell
```

اسکریپت داده‌سازی روی هر دیتابیسی جز `karvo_test_db` متوقف می‌شود. حساب‌ها و آگهی‌های ساخته‌شده آزمایشی‌اند؛ از این فایل روی دیتابیس توسعه یا تولید استفاده نکنید.

سپس از پوشه frontend، در یک ترمینال جدا:

```powershell
$env:NEXT_DIST_DIR='.next-browser-test'
$env:NEXT_PUBLIC_API_BASE_URL='http://localhost:8001/api/v1'
$env:NEXT_PUBLIC_WS_BASE_URL='http://localhost:8001'
node node_modules/next/dist/bin/next dev --port 3001
```

`BROWSER_RESUME=1` در تست فرایندها، مراحل موفق ثبت‌شده در فایل نتیجه قبلی را رد می‌کند و مراحل باقی‌مانده را ادامه می‌دهد. برای آزمون کامل این متغیر را تنظیم نکنید. خروجی‌ها و پوشه ساخت آزمایشی از Git مستثنی هستند.

پس از پایان، فرانت‌اند 3001 را متوقف کنید و فقط سرویس backend پروژه karvo-test را متوقف کنید؛ سرویس توسعه 8000 و داده‌های آن مستقل هستند.


## پنل کارشناس و سازمانی

بعد از آماده‌سازی دیتابیس و داده‌های پایه بالا، از ریشه پروژه اجرا کنید:

```powershell
Get-Content backend/tests/browser_panel_seed.py -Raw | docker compose -p karvo-test -f compose.yaml -f compose.test.yaml -f compose.browser-test.yaml exec -T backend python manage.py shell
```

این داده‌ساز نیز فقط دیتابیس `karvo_test_db` را می‌پذیرد و نقش کارشناس، کارشناس دوم و سازمانی همراه با ۲۲ مأموریت آزمایشی می‌سازد. اجرای دوباره، وضعیت همین مأموریت‌های آزمایشی را برای تکرار تست بازنشانی می‌کند.

از پوشه frontend و با همان متغیرهای مسیر Playwright و Chrome:

```powershell
npm run test:browser:panels
```

پوشش: خطا و تلاش مجدد، محدودبودن مأموریت‌ها به کارشناس، صفحه‌بندی، فیلتر وضعیت واقعی، جلوگیری از شروع دوباره با کلیک تکراری، ثبت گزارش و حفظ متن هنگام خطا، مشاهده گزارش توسط درخواست‌کننده، ثبت و پاسخ شکایت، تازه‌سازی آمار سازمانی، کنترل دسترسی و نمایش موبایل. خطاهای 503 در دو سناریو عمداً با Playwright تزریق می‌شوند؛ مسیرهای موفق از API و دیتابیس واقعی محیط تست استفاده می‌کنند.

گزارش در `artifacts/browser-audit/panel-results.json` و تصاویر در `expert-mobile.png` و `organization-mobile.png` ذخیره می‌شود.


## مدیریت محتوا و تنظیمات عمومی

با فرانت‌اند آزمایشی 3001 و API آزمایشی 8001 بالا و داده‌های پایه `browser_seed.py`:

```powershell
npm run test:browser:content
```

این آزمون با حساب مدیر آزمایشی، مقاله و تصویر واقعی، FAQ، بنر و یک ویدیوی WebM ضبط‌شده از canvas می‌سازد. پیش‌نویس، انتشار، ویرایش با حفظ فایل، لغو انتشار، صفحه‌بندی، استفاده مجدد از schema فرم، حفظ ورودی هنگام خطا، تنظیمات عمومی، جلوگیری از ذخیره تکراری و انتقال تغییرات به فوتر و صفحه اصلی در تب باز بررسی می‌شوند. خطاهای 503 فقط در سناریوهای خطا تزریق می‌شوند؛ مسیر موفق به API واقعی دیتابیس مجزا متصل است.

تنظیمات عمومی آزمایشی در پایان به مقدار قبل برمی‌گردند. محتوای آزمایشی در دیتابیس جدا می‌ماند؛ روی داده‌های اصلی اجرا نکنید. گزارش `artifacts/browser-audit/content-results.json` و تصاویر `content-editor-mobile.png` و `settings-mobile.png` هستند.


## منوی مطابق قالب ارسالی

`npm run test:browser:header` روی localhost:3000، عرض‌های ۳۲۰، ۳۹۰، ۷۶۸، ۱۰۲۴، ۱۲۸۰ و ۱۴۴۰، محل لوگو و منو، عدم اسکرول افقی، کشوی موبایل، بسته‌شدن پس از ناوبری و لینک‌های واقعی پلاک منطقه/گذر موقت، مقایسه و ورود را بررسی می‌کند. پیش‌نیاز Playwright و Chrome مانند بالا است.

با `HEADER_AUTH_TEST=1` فقط سناریوی ورود واقعی حساب آزمایشی، داشبورد، مقایسه و خروج موبایل اجرا می‌شود. `BROWSER_BASE_URL` باید فرانت‌اند مجزای تست روی 3001 یا 3002 باشد؛ پیش از ورود، اسکریپت اتصال آن به API مجزای 8001 را تأیید می‌کند. برای پورت 3002، CORS و CSRF سرویس آزمایشی هم باید همان پورت را بپذیرند. حساب از browser_seed.py است و روی سایت اصلی استفاده نمی‌شود.

خروجی در artifacts/header/results.json و auth-results.json و تصاویر همان پوشه است. منوهای نمایندگی، گالری، علاقه‌مندی و مقایسه در زیرمنوی خرید حفظ شده‌اند؛ شناسنامه در خدمات قرار دارد. لینک‌های غیرفعال قبلی همچنان به‌زودی مشخص شده‌اند.
