# راهنمای عملیات آزادگذر

این ابزارها روی پروژه محلی بررسی شده‌اند. تأیید ظرفیت سرور واقعی، دامنه و گواهی عمومی نیاز به اجرای همین بررسی‌ها روی محیط استقرار دارد. پیامک طبق درخواست کاربر در این مرحله تغییر یا آزمایش نشد.

## پایش فعال محلی

سرویس `karvo-monitor-1` هر ۶۰ ثانیه خروجی JSON می‌دهد. اجزا: دیتابیس، خواندن/نوشتن کش، broker، پاسخ worker، طول صف پیش‌فرض Celery، فضای فایل‌سیستم برنامه و رسانه، وجود بکاپ کامل جدیدتر از ۲۶ ساعت. حجم لاگ محدود است. وضعیت `alert` در لاگ ثبت می‌شود؛ مقصد ایمیل/پیامک/سامانه هشدار بیرونی پیکربندی نشده است.

```powershell
docker compose -p karvo -f compose.yaml -f compose.dev.yaml -f compose.monitor-dev.yaml up -d --no-build monitor
docker logs --tail 5 karvo-monitor-1
docker exec karvo-backend-1 python manage.py ops_check
```

دستور یک‌باره در خرابی exit code غیرصفر می‌دهد. برای توقف فقط پایش: همان دستور Compose با `stop monitor`.

- `/api/health/`: زنده‌بودن HTTP، مستقل از دیتابیس.
- `/api/ready/`: آمادگی دیتابیس، کش و broker؛ پاسخ ۲۰۰ یا ۵۰۳ و بدون نمایش اطلاعات زیرساخت/کلید. GET/HEAD مجاز است.
- خرابی worker در `ops_check` دیده می‌شود؛ APIهای خواندن می‌توانند در این حالت همچنان آماده باشند.
- timeout سوکت به‌تنهایی DNS را محدود نمی‌کند؛ probeهای شبکه single-flight، با سقف چهار thread و زمان انتظار محدود اجرا می‌شوند.
- بررسی تازه‌بودن بکاپ صرفاً سن و وجود فایل‌های snapshot را کنترل می‌کند؛ جای آزمایش بازیابی و بررسی checksum را نمی‌گیرد.

## بکاپ و بازیابی

ابزار `scripts/ops_backup.py` فقط به Python و Docker CLI نیاز دارد. فایل باینری pg_dump از مسیر شل ویندوز redirect نمی‌شود؛ خروجی باینری مستقیم نوشته می‌شود. dump و اثرانگشت ردیف‌های تمام جدول‌ها از یک snapshot صادرشده PostgreSQL خوانده می‌شوند. آرشیو رسانه، SHA-256 آرشیوها و فایل‌های رسانه و manifest نیز ذخیره می‌شوند. یک پوشه بدون manifest نهایی، بکاپ کامل محسوب نمی‌شود.

```powershell
python scripts/ops_backup.py backup --db-container karvo-db-1 --app-container karvo-backend-1
python scripts/ops_backup.py drill artifacts/ops/project-backups/نام-پوشه
```

خروجی پیش‌فرض `artifacts/ops/project-backups` خصوصی است و وارد Git یا Docker image نمی‌شود. لینک آخرین نسخه آزمایش‌شده در `artifacts/ops/project-restore-result.json` ثبت شده است.

بازیابی آزمایشی فقط کانتینر `karvo-test-db-1` با دیتابیس پایه `karvo_test_db` را قبول می‌کند. یک دیتابیس تصادفی جدید با پیشوند `karvo_restore_drill_` ساخته می‌شود؛ هیچ دیتابیس موجود بازنویسی نمی‌شود. تعداد و اثرانگشت محتوای تمام جدول‌ها و هش همه فایل‌ها با manifest مقایسه می‌شوند؛ سپس فقط همان دیتابیس موقت حذف می‌شود. فایل‌های بازیابی‌شده و گزارش در `artifacts/ops/project-restore-drills` باقی می‌مانند.

برای یکسان‌بودن نقطه زمانی DB و رسانه، هنگام بکاپ نهایی نوشتن/حذف آپلودها را در حالت نگهداری متوقف کنید یا از snapshot هماهنگ فایل‌سیستم استفاده کنید. snapshot دیتابیس به‌تنهایی تغییرات هم‌زمان فایل‌ها را اتمیک نمی‌کند.

بکاپ فعلی محلی و رمزنگاری‌نشده است؛ جای بکاپ رمزگذاری‌شده خارج از سرور را نمی‌گیرد. فایل `.env.prod`، کلیدهای TLS و اطلاعات بازیابی سرویس‌های بیرونی باید جداگانه در مخزن امن نگهداری شوند. زمان‌بندی روزانه، نگهداشت نسخه‌ها و انتقال خارج از سرور روی سرور واقعی هنوز فعال نشده‌اند. پس از راه‌اندازی، خروجی کار روزانه باید در همان مسیری قرار بگیرد که monitor با `KARVO_BACKUP_DIR` می‌خواند.

## تکرار تست فشار و مانور خرابی

از ریشه پروژه، بدون دست‌زدن به پروژه `karvo`:

```powershell
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml build test
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml -f compose.ops-test.yaml up -d --no-build backend celery_worker
docker exec karvo-test-backend-1 python manage.py migrate --noinput
docker exec karvo-test-backend-1 python manage.py shell -c "import tests.load.seed_volume"
docker exec karvo-test-backend-1 python manage.py shell -c "import tests.load.run_volume"
python scripts/ops_fault_drill.py
```

fixture فقط نام دیتابیس `karvo_test_db` را می‌پذیرد؛ شامل ۵۰هزار آگهی، ۵هزار کاربر، ۳هزار مقاله، ۳هزار ویدیو، ۲۰هزار اعلان و ۳۰هزار بازدید است. داده‌ها واقعی‌نما و صرفاً آزمایشی‌اند. درخواست بار فقط به loopback همان کانتینر ارسال می‌شود و ارسال OTP/ایمیل ندارد. APIهای آگهی و فیلتر و صفحه عمیق، خلاصه مقاله و ویدیو، کاربران مدیر، اعلان و تنظیمات عمومی پوشش داده شده‌اند.

پس از انتظار برای ready و گرم‌کردن مسیرها، مراحل شامل ۵ کاربر/۱۵ ثانیه، ۲۰ کاربر/۳۰ ثانیه، ۵۰ کاربر/۱۵ ثانیه و بازیابی ۵ کاربر/۱۵ ثانیه. HTTP، سقف تعداد ردیف‌ها، عدم ارسال content در خلاصه‌ها، اعمال برند و اندازه پاسخ بررسی می‌شوند. شرط پایه: خطای صفر و P95 کمتر از ۲ ثانیه در حالت عادی و بازیابی. بالاتر از ۲ ثانیه برای مرحله پایدار یا ۵ ثانیه برای جهش، جداگانه `capacity_warning` ثبت می‌شود. معیارهای جهشی را با معیار پایه یکسان فرض نکنید.

خروجی نهایی: `backend/artifacts/ops/load.json`. این نتیجه مربوط به Docker محلی با منابع مشترک است؛ هیچ ظرفیت تجاری یا SLA سرور واقعی از آن نتیجه نمی‌شود. این تست HTTP کوتاه است و جای تست ماندگاری چندساعته، پخش ویدیوی حجیم، بارگذاری فایل و WebSocket پرتعداد را نمی‌گیرد.

مانور خرابی فقط worker، Redis و دیتابیس تست را متوقف و در finally دوباره راه‌اندازی می‌کند. گزارش: `artifacts/ops/monitor-faults.json`. پس از پایان، فقط backend و worker تست را متوقف کنید؛ دیتابیس و Redis تست را حذف نکنید. داده‌های حجیم فقط با `python manage.py shell -c "import tests.load.cleanup_volume"` در همان محیط تست پاک می‌شوند؛ این ابزار فقط پیشوندهای ops-load را حذف می‌کند و نام دیتابیس را کنترل می‌کند.

## استقرار production

فایل‌ها: `compose.prod.yaml`، `.env.prod.example`، `docker/prod/backend.Dockerfile` و `docker/prod/nginx.conf.template`.

تنظیمات سرور در `config.settings_production` جدا هستند: DEBUG خاموش، PostgreSQL و Redis الزامی، کوکی امن، HTTPS، کلید مناسب، originهای HTTPS و جلوگیری از console OTP. اعتماد به `X-Forwarded-Proto` فقط با گزینه صریح و پشت پراکسی کنترل‌شده انجام می‌شود. قالب ارائه‌شده DB، Redis و backend را روی پورت عمومی منتشر نمی‌کند. کانتینر برنامه با UID 10001 اجرا می‌شود. تنها پراکسی پورت‌های ۸۰ و ۴۴۳ دارد. TLS، انتقال HTTP به HTTPS، عبور WebSocket، رسانه و چرخش لاگ در قالب لحاظ شده‌اند. Access log حاوی query token غیرفعال است.

مقادیر نمونه عمداً قابل استقرار نیستند؛ کلید و رمزهای `change-me` رد می‌شوند. دامنه، اطلاعات واقعی محیط و مسیر گواهی معتبر را روی سرور وارد کنید. `.env.dev` را تغییر ندهید. قبل از ساخت ایمیج انتشار، از پوشه frontend دستور `npm run build:django` را اجرا کنید تا bundle فرانت همان نسخه به Django منتقل شود.

راه‌اندازی مرحله‌ای روی سرور لینوکسی، با `.env.prod` واقعی:

```text
docker compose --env-file .env.prod -p karvo-prod -f compose.yaml -f compose.prod.yaml up -d db redis
docker compose --env-file .env.prod -p karvo-prod -f compose.yaml -f compose.prod.yaml build backend celery_worker monitor
docker compose --env-file .env.prod -p karvo-prod -f compose.yaml -f compose.prod.yaml run --rm backend python manage.py migrate --noinput
docker compose --env-file .env.prod -p karvo-prod -f compose.yaml -f compose.prod.yaml run --rm backend python manage.py collectstatic --noinput
docker compose --env-file .env.prod -p karvo-prod -f compose.yaml -f compose.prod.yaml run --rm backend python manage.py check --deploy
docker compose --env-file .env.prod -p karvo-prod -f compose.yaml -f compose.prod.yaml up -d backend celery_worker monitor proxy
```

صدور/تمدید خودکار گواهی، فایروال سرور، مجوز فایل‌ها، مقصد هشدار بیرونی، نگهداشت و بکاپ خارج از سرور و ظرفیت منابع باید روی سرور واقعی تأیید شوند. گواهی تولیدشده در آزمون محلی فقط برای تست است و نباید در استقرار استفاده شود.

HSTS فعلاً یک ساعت و بدون includeSubDomains/preload است. به همین دلیل دو هشدار W005 و W021 باقی می‌مانند؛ مخفی نشده‌اند. فقط پس از تأیید HTTPS همه زیردامنه‌ها و تصمیم درباره preload، گزینه‌های مربوط را فعال کنید. مبنای بررسی تنظیمات: [چک‌لیست رسمی استقرار Django](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/).

## تغییر عملکرد یافت‌شده در این مرحله

در فهرست خلاصه خودرو، کاور بعد از تعیین ۲۰ ردیف همان صفحه دریافت می‌شود؛ در کوئری OFFSET دیگر برای ردیف‌های ردشده کاور محاسبه نمی‌شود. قرارداد پاسخ، ترتیب، فیلتر، لینک تصویر و نمایش علاقه‌مندی تغییر نکرده است. سه کوئری ثابت (شمارش، ردیف‌های صفحه، کاورهای همان صفحه) جای دو کوئری با subquery وابسته به عمق صفحه را گرفته‌اند. این تغییر تست رگرسیون دارد و migration لازم ندارد.


## نتیجه اجرای محلی ۲۴ اکتبر ۲۰۲۶

- فشار نهایی: ۱۲۹۳ درخواست بدون خطای HTTP یا قرارداد پاسخ. P95 کل مرحله عادی ۵۰۶ میلی‌ثانیه، ۲۰ هم‌زمان ۱۷۶۹ میلی‌ثانیه، جهش ۵۰ هم‌زمان ۳۸۸۰ میلی‌ثانیه و بازیابی ۸۱۳ میلی‌ثانیه. در فیلتر آگهی، P95 مرحله پایدار حدود ۲۶۴۴ میلی‌ثانیه بود؛ این مسیر هنوز از میانگین مراحل کندتر است. آزمون روی میزبان مشترک است و تایید ظرفیت سرور نهایی نیست.
- بازیابی داده حجیم: ۵۰ جدول، ۱۱۲۲۲۳ ردیف و ۲۰۹ فایل با تطبیق کامل؛ حدود ۶۰ ثانیه در محیط محلی.
- بکاپ خود پروژه فعلی نیز بازیابی شد: ۵۰ جدول، ۵۴۲ ردیف و ۲۳۵ فایل با تطبیق کامل؛ حدود ۱۶ ثانیه. دیتابیس اصلی فقط خوانده شد و بازیابی داخل دیتابیس تصادفی تست انجام شد.
- قالب Nginx با `nginx -t`، پاسخ HTTPS از ready، ریدایرکت HTTP و دریافت رسانه بررسی شد. مذاکره TLSv1.3 با گواهی مورداعتماد آزمایشی محلی موفق بود. گواهی عمومی دامنه واقعی بررسی نشده است.
- ایمیج production ساخته و با UID 10001 بررسی شد؛ ارتباط DB، کش، broker و worker درست بود. check --deploy دو هشدار اختیاری HSTS توضیح‌داده‌شده دارد؛ تنظیمات توسعه همچنان مخصوص localhost باقی مانده‌اند.
- جزئیات خام و نسخه پشتیبان خصوصی در پوشه‌های `artifacts/ops` و `backend/artifacts/ops` هستند. آن‌ها را منتشر نکنید.


آزمون‌های رگرسیون مرتبط و ابزار بکاپ:

```text
docker compose -p karvo-test -f compose.yaml -f compose.test.yaml run --rm --no-deps test pytest tests/api/test_operational_health.py tests/api/test_catalog_api.py tests/api/test_content_api.py -q
python scripts/test_ops_backup.py
```

اسکریپت `scripts/ops_production_smoke.py` برای اجرا داخل ایمیج production با دیتابیس تست نوشته شده است؛ آگهی، خلاصه مقاله/ویدیو، URLهای HTTPS و دسترسی احرازشده مدیر را بررسی می‌کند. همین سناریو با موفقیت اجرا شد؛ به دیتابیس اصلی یا سرویس پیامک/ایمیل درخواست ارسال نمی‌کند.
