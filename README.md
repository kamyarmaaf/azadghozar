# آزادگذر — Karvo

پروژهٔ Django/DRF و Next.js برای بازار خودرو و پنل‌های کاربران. محیط توسعه از PostgreSQL، Redis و Celery استفاده می‌کند.

## ساختار اصلی

- `backend/apps/` و `backend/config/`: تنها سورس فعال بک‌اند؛ `manage.py` داخل `backend/` است.
- `frontend/src/`: رابط و اتصال به API؛ وابستگی‌های Node فقط در `frontend/package.json` و lockfile همان پوشه‌اند.
- `frontend/public/`: فایل‌های عمومی؛ `frontend/source-assets/` منابع لازم برای بازسازی فایل‌های بهینه‌شده است.
- `frontend/scripts/` و `backend/tests/`: بررسی‌های مرورگر و بک‌اند.
- `scripts/`: ابزارهای اجرای محلی؛ فایل‌های Compose از ریشهٔ همین پروژه اجرا می‌شوند.

## راه‌اندازی اولیهٔ محلی

Docker Desktop را روشن کنید و این فرمان‌ها را در PowerShell ریشهٔ پروژه اجرا کنید. فایل تنظیمات موجود بازنویسی نمی‌شود:

```powershell
if (-not (Test-Path .env.dev)) { Copy-Item .env.dev.example .env.dev }
docker compose -p karvo -f compose.yaml -f compose.dev.yaml build
docker compose -p karvo -f compose.yaml -f compose.dev.yaml up -d db redis
docker compose -p karvo -f compose.yaml -f compose.dev.yaml run --rm backend python manage.py migrate
.\scripts\start-local.ps1
```

برای اجرای دفعات بعد، پس از آماده‌شدن Docker، فقط `.\scripts\start-local.ps1` لازم است. این اسکریپت سرویس‌های بک‌اند، دیتابیس، Redis، Workerها، زمان‌بند و پایان‌دهندهٔ مزایده را با داده‌های موجود روشن می‌کند. پس از تغییر مدل‌ها، `migrate` را نیز اجرا کنید.

بررسی سلامت و ساخت مدیر:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/ready/
docker compose -p karvo -f compose.yaml -f compose.dev.yaml exec backend python manage.py check
docker compose -p karvo -f compose.yaml -f compose.dev.yaml exec backend python manage.py createsuperuser
```

نمونهٔ توسعه برای OTP از حالت کنسول استفاده می‌کند؛ کلید واقعی را در فایل نمونه قرار ندهید. [راهنمای تنظیمات محرمانه](LOCAL-SECRETS-FA.md).

## اجرای فرانت با ویرایش زنده

در ترمینال جداگانه، از ریشهٔ پروژه:

```powershell
Set-Location frontend
if (-not (Test-Path .env.local)) { Copy-Item .env.local.example .env.local }
npm ci
npx next dev -p 3002
```

رابط روی `http://localhost:3002` و API روی `http://localhost:8000/api/v1` است. در صورت تغییر پورت، مبدأ فرانت باید در `CORS_ALLOWED_ORIGINS` و `CSRF_TRUSTED_ORIGINS` تنظیمات محلی مجاز باشد. راهنمای فرانت و ساخت خروجی در [frontend/README-FA.md](frontend/README-FA.md) است.

برای نمایش نسخهٔ ساخته‌شده از طریق Django روی همان پورت ۸۰۰۰، داخل `frontend/` اجرا کنید:

```powershell
npm run build:django
```

این فرمان خروجی تولیدشده را در `backend/templates/frontend/`، `backend/static/frontend/` و `backend/frontend_public/` جایگزین می‌کند. سورس داخل `frontend/src/` است؛ فایل‌های خروجی را دستی ویرایش نکنید.

## بررسی و توقف

```powershell
docker compose -p karvo -f compose.yaml -f compose.dev.yaml ps
docker compose -p karvo -f compose.yaml -f compose.dev.yaml logs --tail 100 backend celery_worker listing_alert_worker celery_beat auction_finalizer
docker compose -p karvo -f compose.yaml -f compose.dev.yaml stop
```

تست‌ها در پروژهٔ مستقل `karvo-test` با PostgreSQL اجرا می‌شوند:

```powershell
.\run-tests.ps1 fast
```

دسته‌های تست، آزمون‌های مرورگر و کنترل کامل در [راهنمای تست](README-TESTS-FA.md) و [تست مرورگر فرانت](frontend/BROWSER-TESTS-FA.md) توضیح داده شده‌اند. نتیجهٔ اجرای هر تست را جداگانه بررسی کنید؛ وجود اسکریپت به معنی قبولی همهٔ سناریوها نیست.

## راهنماهای جاری

- [بک‌اند و مسیرهای API](backend/README.md)
- [عملیات و پردازش‌های پس‌زمینه](OPS-RUNBOOK-FA.md)
- [حساب نمایشگاه و نمایندگی](BUSINESS_REGISTRATION_CHANGES.md)
- [گزینه‌های کاتالوگ](CATALOG-OPTIONS-FA.md)
- [گفت‌وگو با فروشنده](MESSAGING-FA.md) و [پشتیبانی](backend/AI-SUPPORT-FA.md)
- [درخواست بازدید](backend/VISIT-REQUESTS-FA.md)
- [هشدار خودرو](LISTING-ALERTS-FA.md) و [امتیازها](REFERRAL-POINTS-FA.md)
- [اپراتور شناسنامه](SMART-OPERATOR-FA.md) و [شناسنامهٔ شخصی](frontend/SMART-VEHICLE-FA.md)
- [خبرنامه](frontend/NEWSLETTER-FA.md)، [اعلان همگانی](frontend/BROADCASTS-FA.md) و [سئو](frontend/SEO-FA.md)

فایل‌های دیتابیس، `media/`، `private-media/`، migrationها و منابع اصلی تصاویر/مدل‌ها بخشی از پاک‌سازی فایل‌های نمونه نیستند. خروجی‌های ساخته‌شده را می‌توان از سورس بازسازی کرد؛ کپی تو‌در‌توی `backend/backend/` در ساختار فعال وجود ندارد.
