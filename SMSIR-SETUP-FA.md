# اتصال SMS.ir به آزادگذر

برای OTP ثبت‌نام، ورود و بازیابی رمز، از API نسخه دوم SMS.ir استفاده شده است: `POST https://api.sms.ir/v1/send/verify`.

## تنظیمات
در فایل `.env.dev` یا تنظیمات محیط سرور، مقدارها را قرار دهید:

```dotenv
SMSIR_API_KEY=YOUR_REAL_API_KEY
SMSIR_TEMPLATE_ID=YOUR_APPROVED_NUMERIC_TEMPLATE_ID
SMSIR_CODE_PARAMETER=code
OTP_CONSOLE_MODE=0
```

**نکته:** علاوه بر کلید API، باید در پنل SMS.ir یک قالب تأیید بسازید/تأیید کنید و شناسه عددی آن را بگذارید. نام متغیر قالب باید با `SMSIR_CODE_PARAMETER` یکسان باشد (پیش‌فرض `code`). هیچ کلیدی را در فرانت یا مخزن Git قرار ندهید.

## اجرای Docker

```powershell
cd D:\zeroteam\karvo
docker compose -f compose.yaml -f compose.dev.yaml up -d --build backend celery_worker
docker compose -f compose.yaml -f compose.dev.yaml exec backend python manage.py check
docker compose -f compose.yaml -f compose.dev.yaml exec backend python manage.py test apps.accounts.tests.test_smsir_gateway
docker compose -f compose.yaml -f compose.dev.yaml logs -f backend celery_worker
```

با کلیک روی ارسال OTP از صفحات فعلی فرانت، باید پیامک به شماره مربوطه ارسال شود. برای تأیید تحویل به گوشی، گزارش SMS.ir را بررسی کنید.

## پیامک پاسخ پشتیبان

در پنل SMS.ir یک قالب جداگانه با متغیر `SITE` بسازید و شناسهٔ نسخهٔ تأییدشده را در محیط بک‌اند و Celery قرار دهید. متن پیشنهادی قالب «آزادگذر: پشتیبان به پیام شما پاسخ داد. برای دیدن پاسخ، وارد سایت شوید و چت آنلاین را باز کنید. #SITE#» است.

```dotenv
SMSIR_SUPPORT_REPLY_TEMPLATE_ID=
SMSIR_SUPPORT_REPLY_SITE_URL=https://example.com
```

نشانی بالا را با نشانی عمومی HTTPS سایت جایگزین کنید. مقدار `SITE` باید حداکثر ۲۵ نویسه باشد. این قابلیت از همان کلید `SMSIR_API_KEY` استفاده می‌کند. بعد از اعمال مهاجرت، بک‌اند و `celery_worker` باید با تنظیمات جدید اجرا شوند. ستون «وضعیت پیامک پاسخ» کنار پیام‌های گفتگو در مدیریت Django، نتیجهٔ ارسال به سرویس پیامک را نشان می‌دهد.
