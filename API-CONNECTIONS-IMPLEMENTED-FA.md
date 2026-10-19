# اتصال امکانات داخلی آزادگذر

این تغییرات شامل مزایده، شناسنامه هوشمند، تعرفه یا درگاه پرداخت نیست.

## امکانات فعال
- پنل مدیریت: ایجاد و ویرایش مقاله، ویدیو، پرسش متداول و بنر؛ پیش‌نویس/انتشار؛ بارگذاری تصویر و ویدیو.
- تنظیمات عمومی: نام سایت، تماس پشتیبانی، اطلاعیه و فعال/غیرفعال کردن پذیرش خبرنامه؛ مصرف تنظیمات در فوتر.
- خبرنامه: ذخیره رضایت و ایمیل، جلوگیری از عضویت تکراری و API لغو عضویت با توکن تصادفی؛ ارسال ایمیل انجام نمی‌شود.
- تاریخچه بازدید شخصی: صفحه‌بندی، نمایش آگهی‌های فعال و پاک‌کردن تاریخچه بدون حذف آمار کلی.
- اعلان‌ها: تغییر وضعیت آگهی، تغییر وضعیت/ارجاع/زمان‌بندی خدمت و نتیجه رسیدگی پرونده؛ خوانده‌شدن اعلان قابل ذخیره است.
- گزارش فروشنده: بازدید و کلیک تماس روزانه طی ۳۰ روز اخیر، با دسترسی محدود به مالک/مدیر کسب‌وکار. رویدادهای تکراری در ۳۰ دقیقه یکی شمرده می‌شوند. کلیک تماس فقط برای کاربران واردشده ثبت می‌شود و معادل مکالمه نیست. آمار قدیمی بازسازی نمی‌شود.
- بازرسی: اتصال فرم به شناسه واقعی آگهی؛ مسیر قابل بازکردن مجدد /services/inspection?listing=ID.
- خدمات: تعیین کارشناس و نوبت توسط مدیر؛ بررسی زمان آینده و تداخل یک‌ساعته کارشناس؛ نمایش نوبت و گزارش کارشناس برای درخواست‌کننده.
- پنل سازمانی: داده واقعی آگهی‌ها و کسب‌وکارها، پرونده‌های شکایت، پاسخ و دفتر داخلی بررسی مدارک مجوز. دسترسی تنها برای staff و نقش‌های org/free_zone_supervisor است. این بخش مجوز رسمی صادر نمی‌کند.
- تخفیف آگهی: original_price اختیاری با اعتبارسنجی بزرگ‌تر بودن از قیمت فعلی؛ نمایش مبلغ قبلی و درصد محاسبه‌شده.
- آمار صفحه اصلی: تعداد آگهی‌های فعال و کسب‌وکارهای تأییدشده از دیتابیس؛ بنرهای منتشرشده از CMS.

## APIها
پیشوند: /api/v1/operations/
- public/ : تنظیمات عمومی، بنرها، آمار و وضعیت سرویس‌های بیرونی
- articles/، videos/، faqs/، banners/ : مدیر؛ GET/POST/PATCH/OPTIONS
- settings/ : مدیر؛ GET/PATCH
- notifications/ : اعلان‌های کاربر؛ GET/PATCH
- history/ و history/clear/ : تاریخچه شخصی؛ GET و DELETE
- analytics/ : گزارش ۳۰ روزه آگهی‌های متعلق به کاربر/کسب‌وکار قابل مدیریت
- contact/ID/ : ثبت کلیک تماس کاربر واردشده؛ POST
- cases/ : ثبت و مشاهده پرونده‌های خود کاربر
- organization/ : صف پرونده‌های سازمانی؛ PATCH برای رسیدگی
- organization/summary/، organization/businesses/، organization/listings/ : گزارش و فهرست صفحه‌بندی‌شده
- permits/ : دفتر بررسی داخلی مدارک سازمانی
- newsletter/ : POST با email و consent=true
- newsletter/unsubscribe/TOKEN/ : POST برای لغو عضویت؛ توکن نباید در فهرست عمومی افشا شود.

## اتصال سرویس‌دهنده در آینده
محل توسعه: backend/apps/service_requests/providers.py
قرارداد OfficialProvider دو عملیات submit و status دارد. در حال حاضر get_provider همیشه ProviderUnavailable می‌دهد و capabilities همه اتصال‌ها را not_configured گزارش می‌کند. هیچ درخواست شبکه، استعلام یا نتیجه ساختگی تولید نمی‌شود.

بعد از دریافت مستندات سرویس‌دهنده، adapter اختصاصی با احراز هویت، timeout، اعتبارسنجی پاسخ، رضایت کاربر، امضای callback و تست یکپارچگی پیاده‌سازی و در get_provider ثبت شود. کلیدها فقط در secret/environment سمت سرور قرار گیرند. صرفاً قراردادن یک URL یا کلید، بدون پیاده‌سازی قرارداد سرویس‌دهنده، اتصال را فعال نمی‌کند. درگاه پرداخت در این قرارداد جایی ندارد.

## فایل‌های اصلی این مرحله
بک‌اند:
- backend/apps/operations/{apps,models,serializers,views,urls,signals,admin}.py
- backend/apps/operations/migrations/0001_initial.py و 0002_organizationpermit.py
- backend/apps/catalog/{models,serializers,views}.py
- backend/apps/catalog/migrations/0015_vehiclelisting_original_price.py
- backend/apps/service_requests/{providers,services}.py
- backend/config/{settings,urls}.py
- backend/tests/api/test_operations_api.py

فرانت‌اند:
- frontend/src/lib/{operations-api,listing-api,service-request-api,routes,feature-status}.ts
- frontend/src/components/dashboard/{ActivityPanels,ContentManagementPanel,OrganizationPanel,DashboardLayout}.tsx
- frontend/src/components/layout/{NewsletterForm,Footer}.tsx
- frontend/src/components/home/HomePage.tsx
- frontend/src/components/pages/{AdminDashboardPage,BuyerDashboardPage,SellerDashboardPage,GalleryDashboardPage,ServicesPage,VehicleDetailsPage,SellPage}.tsx
- frontend/src/components/services/{AdminServiceRequestsPanel,MyServiceRequestsPanel}.tsx
- frontend/src/components/vehicle/PublicListingCard.tsx
- frontend/src/components/AppShell.tsx

## استقرار
Migrationهای افزایشی را پیش از عرضه کد جدید اجرا کنید: python manage.py migrate --noinput
هیچ داده نمونه، کاربر مدیریتی یا تراکنش پرداخت با این تغییرات ایجاد نشده است.

## نتیجه بررسی نهایی
- تست‌های بک‌اند کاتالوگ، درخواست خدمات و عملیات: ۵۵ تست موفق؛ چهار هشدار موجود درباره تغییر پیش‌فرض URLField در Django 6، بدون شکست تست.
- تست‌های واحد فرانت‌اند: ۳۶ تست موفق، بدون شکست.
- npm run build و بررسی TypeScript داخل بیلد: موفق.
- Django system check: بدون مشکل؛ makemigrations --check --dry-run: بدون تغییر مدل ثبت‌نشده.
- Migrationهای جدید روی دیتابیس محلی اجرا شدند.
- بررسی HTTP: API عمومی عملیات پاسخ واقعی داد و مسیر درخواست کارشناسی متصل به آگهی با وضعیت ۲۰۰ باز شد.
- محدودیت بررسی: بررسی بصری نهایی صفحات در دسکتاپ و موبایل به‌علت timeout ابزار مرورگر کامل نشد؛ موفقیت بیلد و پاسخ HTTP به معنی تأیید بصری تمام صفحات نیست.
