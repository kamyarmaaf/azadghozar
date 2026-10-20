# آزمون واقعی مرورگر

اسکریپت‌های این پوشه از Playwright و Chrome مستقل استفاده می‌کنند؛ نشست مرورگر کاربر را باز یا تغییر نمی‌دهند.

- `npm run test:browser:public`: مسیرهای عمومی روی عرض‌های ۱۴۴۰، ۳۹۰، ۷۶۸ و ۳۲۰؛ خطای JavaScript، پاسخ HTTP، landmark اصلی و عرض واقعی صفحه بررسی می‌شود. تصاویر و JSON در `artifacts/browser-audit/` ذخیره می‌شوند. پاسخ 404 اطلاعات منتشرنشده تماس با ما ثبت می‌شود و به‌عنوان وضعیت محتوایی شناخته می‌شود.
- `npm run test:browser:flows`: ورود فروشنده، ثبت چهارمرحله‌ای آگهی با پنج تصویر، تأیید مدیر، علاقه‌مندی، مقایسه، پیام، بازدید، پروفایل کسب‌وکار و اعضا را از رابط واقعی اجرا می‌کند.
- `npm run test:browser:account`: جست‌وجو، نگهداری فیلتر، کنترل دسترسی مدیر، پروفایل و عکس، خروج و جست‌وجوی موبایل را بررسی می‌کند.

## پیش‌نیاز

ماژول Playwright باید نصب باشد یا مسیر `index.mjs` آن در متغیر محیطی `PLAYWRIGHT_MODULE` مشخص شود. `BROWSER_EXECUTABLE` مسیر Chrome موجود است. نصب مرورگر جدید الزامی نیست.

تست عمومی به‌طور پیش‌فرض سایت `http://localhost:3000` را می‌خواند؛ `BROWSER_BASE_URL` آن را تغییر می‌دهد. تست‌های حساب و فرایندها فقط فرانت‌اند آزمایشی پورت 3001 یا 3002 و API آزمایشی پورت 8001 را می‌پذیرند. پیش از ورود حساب آزمایشی، اتصال به API مجزا بررسی می‌شود.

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

## ثبت‌نام واقعی و اجرای نهایی ۲۰ اکتبر ۲۰۲۶

`npm run test:browser:signup` ثبت‌نام موبایلی با شماره تازه، کد دعوت، OTP با ارقام فارسی، تکمیل اطلاعات و ورود به داشبورد را بررسی می‌کند. امتیاز واقعی دعوت‌کننده و دعوت‌شونده در دیتابیس کنترل می‌شود: هرکدام ۳ امتیاز. پیش از اجرا، نام دیتابیس `karvo_test_db` و فعال‌بودن `OTP_CONSOLE_MODE` بررسی می‌شوند؛ کد پیامک صرفاً از لاگ کانتینر آزمایشی خوانده می‌شود و در خروجی چاپ نمی‌شود.

برای انتخاب فرانت‌اند مجزا، `BROWSER_BASE_URL=http://localhost:3002` را تنظیم کنید و CORS/CSRF بک‌اند آزمایشی را برای همین origin مجاز کنید. اگر کش قدیمی dev پاسخ 404 داد، می‌توان از خروجی جدا و نادیده‌گرفته‌شده `NEXT_DIST_DIR=artifacts/e2e-build-20261020` و فرمان `node node_modules/next/dist/bin/next dev --webpack --port 3002` استفاده کرد. پس از پایان، includeهای تولیدشده این مسیر آزمایشی در tsconfig نباید باقی بمانند.

نتیجه اجرای کامل: ۱۰ سناریوی آگهی و تعاملات، ۵ سناریوی حساب/جستجو/دسترسی و ۱ سناریوی ثبت‌نام، همگی موفق و بدون خطای runtime. گزارش‌های آخر در `flow-results.json`، `account-results.json` و `signup-results.json` داخل `artifacts/browser-audit/` قرار دارند. ۸۴ تست واحد فرانت‌اند و ۹۶ تست API بک‌اند نیز موفق شدند.

دو اصلاح حاصل این اجرا: فرم ثبت‌نام بعد از تأیید OTP و ایجاد نشست کاربر دیگر remount نمی‌شود؛ ورود و paste کد تأیید با ارقام فارسی و عربی پشتیبانی می‌شود. همه داده‌های ساخته‌شده متعلق به محیط مجزای تست هستند.

## صفحه‌بندی پنل فروشنده

در محیط مجزای `karvo-test`، فایل `backend/tests/browser_seller_seed.py` را با `manage.py shell` اجرا کنید؛ این فایل فقط دیتابیس `karvo_test_db` را می‌پذیرد و ۱۰۲ آگهی متعلق به حساب اختصاصی `browser-pagination-seller` می‌سازد. اجرای دوباره فقط آگهی‌های همین حساب آزمایشی را بازنشانی می‌کند.

از frontend با تنظیم `BROWSER_BASE_URL` روی فرانت مجزای 3001 یا 3002 و مسیرهای Chrome/Playwright، فرمان `npm run test:browser:seller` را اجرا کنید. اتصال فرانت به API آزمایشی 8001 پیش از ورود کنترل می‌شود.

پوشش: محدودماندن جدول به ۲۰ ردیف، قبلی/بعدی، آمار مستقل همه آگهی‌ها، فیلتر واقعی جستجو و وضعیت، دسترسی به آگهی‌های بعد از صدم، حذف آخرین ردیف صفحه آخر و برگشت به صفحه قبل، بازیابی پس از خطای 503، لغو درخواست هنگام خروج از تب و عرض موبایل. فقط خطای 503 و تأخیر شبکه در دو سناریو تزریق می‌شوند؛ سایر عملیات از API و دیتابیس واقعی محیط مجزا استفاده می‌کنند.

گزارش: `artifacts/browser-audit/seller-pagination-results.json`؛ تصویر: `seller-pagination-mobile.png`.

## اعلان و تاریخچه بازدید

در بک‌اند مجزای karvo-test فایل `backend/tests/browser_activity_seed.py` را با manage.py shell اجرا کنید. فقط دیتابیس `karvo_test_db` پذیرفته می‌شود؛ ۲۵ اعلان و بازدید برای حساب اختصاصی `browser-activity-buyer` ساخته می‌شود و اجرای دوباره فقط داده‌های همین حساب آزمایشی را بازنشانی می‌کند.

فرمان `npm run test:browser:activity` با فرانت مجزای 3001/3002، API آزمایشی 8001 و مسیرهای Chrome/Playwright، قبلی/بعدی، خوانده‌شدن واقعی، شمارنده، لغو درخواست، تلاش مجدد، پاک‌کردن تاریخچه از صفحه دوم و موبایل را بررسی می‌کند. خطای 503 و تأخیر شبکه در دو سناریو عمداً تزریق می‌شوند. گزارش `artifacts/browser-audit/activity-pagination-results.json` و تصاویر `notifications-desktop.png` و `history-mobile.png` هستند. اطلاعات حساب‌ها و داده‌های اصلی تغییر نمی‌کند.

## ارسال همگانی با worker واقعی

پس از ساخت ایمیج test و آماده‌کردن حساب‌های `browser_seed.py` در دیتابیس مجزا:

```powershell
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml -f compose.browser-test.yaml -f compose.browser-worker.yaml up -d --no-build backend celery_worker
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml exec -T backend python manage.py migrate --noinput
```

فرانت آزمایشی 3002 را به API آزمایشی 8001 وصل کنید. با متغیرهای Chrome/Playwright و `BROWSER_BASE_URL=http://localhost:3002`، فرمان `npm run test:browser:broadcasts` را در frontend اجرا کنید. اسکریپت نام دیتابیس `karvo_test_db` را قبل از ورود تأیید می‌کند. ارسال تنها به حساب‌های همین دیتابیس آزمایشی انجام می‌شود.

پوشش: پیش‌نمایش و انصراف، ثبت واقعی در صف، شبیه‌سازی گم‌شدن پاسخ موفق، بازیابی شناسه بعد از رفرش، جلوگیری از ارسال تکراری، تکمیل واقعی توسط worker، تطبیق تعداد اعلان‌ها با گیرندگان یکتا، دریافت در صندوق خریدار و فروشنده روی موبایل، محدودبودن پنجره به عرض صفحه و منع POST توسط کاربر عادی. گزارش `artifacts/browser-audit/broadcast-results.json` و تصاویر `broadcast-*-mobile.png` هستند.

پس از پایان فقط backend و celery_worker پروژه karvo-test و فرانت آزمایشی را متوقف کنید؛ worker و backend اصلی پروژه karvo نباید متوقف شوند.
