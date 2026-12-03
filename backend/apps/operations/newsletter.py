"""SMTP delivery with a durable recipient ledger and no blind resend after uncertainty."""
from datetime import timedelta
from urllib.parse import urlsplit
from celery import shared_task
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.utils import timezone
from django.utils.html import escape
from .models import NewsletterCampaign, NewsletterDelivery, NewsletterSubscriber


def readiness():
    issues = []
    if not settings.NEWSLETTER_EMAIL_ENABLED:
        issues.append("ارسال ایمیل فعال نشده است.")
    if not settings.EMAIL_HOST or not settings.DEFAULT_FROM_EMAIL:
        issues.append("میزبان SMTP و آدرس فرستنده باید تنظیم شوند.")
    try:
        validate_email(settings.DEFAULT_FROM_EMAIL)
    except ValidationError:
        issues.append("آدرس فرستنده معتبر نیست.")
    if settings.EMAIL_USE_TLS and settings.EMAIL_USE_SSL:
        issues.append("TLS و SSL نباید هم‌زمان فعال باشند.")
    url = urlsplit(settings.NEWSLETTER_PUBLIC_URL)
    if (not url.netloc or url.username or url.password or url.query or url.fragment
            or url.path not in ("", "/") or (url.scheme != "https" and not (
                settings.DEBUG and url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"}))):
        issues.append("نشانی عمومی سایت برای لینک لغو عضویت باید تنظیم شود (HTTPS).")
    return {"ready": not issues, "issues": issues}


def enqueue_newsletter(pk):
    if not settings.CELERY_ENABLED:
        return
    with deliver_newsletter.app.connection_for_write(connect_timeout=3) as connection:
        deliver_newsletter.app.send_task(deliver_newsletter.name, args=[pk], connection=connection, retry=False)


def render_message(campaign, subscriber):
    url = f"{settings.NEWSLETTER_PUBLIC_URL}/newsletter/unsubscribe?token={subscriber.unsubscribe_token}"
    text = f"{campaign.body}\n\nشما عضو خبرنامه آزادگذر هستید.\nلغو عضویت: {url}"
    html = ('<html lang="fa" dir="rtl"><body style="font-family:Tahoma,sans-serif;line-height:2">'
            f'<h1>{escape(campaign.subject)}</h1><div style="white-space:pre-wrap">{escape(campaign.body)}</div>'
            f'<hr><p>شما عضو خبرنامه آزادگذر هستید. <a href="{escape(url)}">لغو عضویت</a></p></body></html>')
    message = EmailMultiAlternatives(campaign.subject, text, settings.DEFAULT_FROM_EMAIL, [subscriber.email],
        headers={"List-Unsubscribe": f"<{url}>", "X-Campaign-ID": str(campaign.pk)})
    message.attach_alternative(html, "text/html")
    return message


def process_newsletter(pk, batch_size=50):
    with transaction.atomic():
        campaign = NewsletterCampaign.objects.select_for_update().get(pk=pk)
        if campaign.status in {"completed", "review"}:
            return
        if campaign.lease_until and campaign.lease_until > timezone.now():
            return  # A duplicated broker message must not start another sender.
        if not readiness()["ready"]:
            campaign.status, campaign.last_error = "failed", "تنظیمات ارسال ایمیل آماده نیست."
            campaign.save()
            return
        campaign.lease_until = timezone.now() + timedelta(minutes=5)
        campaign.status = "sending"
        campaign.last_error = ""
        campaign.save()
        # A crashed SMTP transaction may already have been accepted remotely.
        campaign.deliveries.filter(status="sending").update(status="uncertain")
    try:
        for _ in range(max(1, min(batch_size, 100))):
            with transaction.atomic():
                campaign = NewsletterCampaign.objects.select_for_update().get(pk=pk)
                subscriber = NewsletterSubscriber.objects.filter(
                    pk__gt=campaign.last_subscriber_id, pk__lte=campaign.upper_subscriber_id,
                    consent_at__lte=campaign.created_at, is_active=True,
                ).order_by("pk").first()
                if subscriber is None:
                    campaign.status = "review" if campaign.deliveries.filter(status="uncertain").exists() else "completed"
                    campaign.lease_until = None
                    campaign.save()
                    return
                delivery = NewsletterDelivery.objects.create(campaign=campaign, subscriber=subscriber,
                    status="sending" if subscriber.is_active else "skipped")
                campaign.last_subscriber_id = subscriber.pk
                campaign.lease_until = timezone.now() + timedelta(minutes=5)
                campaign.save()
            if delivery.status == "skipped":
                continue
            # Respect a cancellation made since the recipient was claimed.
            if not NewsletterSubscriber.objects.filter(pk=subscriber.pk, is_active=True).exists():
                outcome = "skipped"
            else:
                try:
                    outcome = "sent" if render_message(campaign, subscriber).send(fail_silently=False) == 1 else "uncertain"
                except Exception:
                    # Never include SMTP exceptions in public logs/API: they may contain addresses or credentials.
                    outcome = "uncertain"
            NewsletterDelivery.objects.filter(pk=delivery.pk).update(status=outcome, updated_at=timezone.now())
            if outcome == "uncertain":
                # Pause on an SMTP problem instead of exhausting every subscriber during an outage.
                NewsletterCampaign.objects.filter(pk=pk).update(status="failed", lease_until=None,
                    last_error="نتیجه آخرین ایمیل مشخص نیست؛ اتصال SMTP را بررسی کنید. ادامه، آن ایمیل را تکرار نمی‌کند.")
                return
        NewsletterCampaign.objects.filter(pk=pk).update(status="queued", lease_until=None)
        return False  # Yield the worker between bounded batches.
    except Exception:
        NewsletterCampaign.objects.filter(pk=pk).update(status="failed", lease_until=None,
            last_error="پردازش متوقف شد؛ ادامه فقط برای مخاطبان پردازش‌نشده است.")
        raise


@shared_task(acks_late=True, reject_on_worker_lost=True)
def deliver_newsletter(pk):
    if process_newsletter(pk) is False:
        try:
            enqueue_newsletter(pk)
        except Exception:
            NewsletterCampaign.objects.filter(pk=pk).update(status="failed", lease_until=None,
                last_error="اتصال به صف برای دسته بعدی برقرار نشد؛ ادامه قابل تلاش مجدد است.")
