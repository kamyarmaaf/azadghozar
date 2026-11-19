from datetime import timedelta
from uuid import uuid4
import socketserver
import threading
import pytest
from django.core import mail
from django.utils import timezone
from apps.operations.models import NewsletterSubscriber, NewsletterCampaign, NewsletterDelivery
from apps.operations.newsletter import process_newsletter, render_message, deliver_newsletter

pytestmark = [pytest.mark.api, pytest.mark.django_db]
BASE = "/api/v1/operations/newsletter-campaigns/"


@pytest.fixture
def configured(settings, monkeypatch):
    settings.NEWSLETTER_EMAIL_ENABLED = True
    settings.NEWSLETTER_PUBLIC_URL = "https://cars.example.com"
    settings.EMAIL_HOST = "smtp.example.com"
    settings.DEFAULT_FROM_EMAIL = "news@example.com"
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    calls = []
    monkeypatch.setattr("apps.operations.newsletter_views.enqueue_newsletter", lambda pk: calls.append(pk))
    return calls


def payload(**extra):
    return {"request_key": str(uuid4()), "subject": "خبرنامه آزادگذر", "body": "متن واقعی خبرنامه", **extra}


def create(api_client, staff_user, **extra):
    api_client.force_authenticate(staff_user)
    response = api_client.post(BASE, payload(**extra), format="json")
    assert response.status_code == 202, response.data
    return NewsletterCampaign.objects.get(pk=response.data["id"])


def test_staff_access_and_readiness(api_client, buyer_user, staff_user):
    for user in (None, buyer_user):
        api_client.force_authenticate(user)
        for path, method in ((BASE, "get"), (BASE, "post"), (BASE + "readiness/", "get"), (BASE + "1/resume/", "post")):
            assert getattr(api_client, method)(path, {}, format="json").status_code in (401, 403)
    api_client.force_authenticate(staff_user)
    status = api_client.get(BASE + "readiness/")
    assert status.data["ready"] is False
    assert "EMAIL_HOST_PASSWORD" not in str(status.data)
    assert api_client.post(BASE, payload(), format="json").status_code == 503
    assert NewsletterCampaign.objects.count() == 0


def test_validation_idempotency_and_no_http_send(api_client, staff_user, configured):
    api_client.force_authenticate(staff_user)
    for extra in ({"subject": " "}, {"body": " "}, {"subject": "bad\r\nBcc: other@example.com"}, {"subject": "x" * 181}, {"body": "x" * 20001}, {"request_key": "bad"}):
        assert api_client.post(BASE, payload(**extra), format="json").status_code == 400
    data = payload()
    first = api_client.post(BASE, data, format="json")
    assert first.status_code == 202
    assert api_client.post(BASE, data, format="json").status_code == 202
    assert NewsletterCampaign.objects.count() == 1
    assert NewsletterDelivery.objects.count() == 0
    assert len(configured) == 2
    assert api_client.post(BASE, {**data, "body": "different"}, format="json").status_code == 409


def test_delivery_rechecks_optout_and_never_sends_late_subscribers(api_client, staff_user, configured, settings):
    old = NewsletterSubscriber.objects.create(email="old@example.com", is_active=False)
    canceled = NewsletterSubscriber.objects.create(email="canceled@example.com")
    active = NewsletterSubscriber.objects.create(email="active@example.com")
    item = create(api_client, staff_user, body="<script>alert('x')</script>\nسلام")
    late = NewsletterSubscriber.objects.create(email="late@example.com")
    api_client.force_authenticate(None)
    path = f"/api/v1/operations/newsletter/unsubscribe/{canceled.unsubscribe_token}/"
    assert api_client.get(path).status_code == 405  # Scanners must not unsubscribe via GET.
    assert api_client.post(path).status_code == 200
    deliver_newsletter.apply(args=[item.pk]).get()
    assert len(mail.outbox) == 1 and mail.outbox[0].to == [active.email]
    html = mail.outbox[0].alternatives[0].content
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert f"/newsletter/unsubscribe?token={active.unsubscribe_token}" in mail.outbox[0].body
    assert mail.outbox[0].extra_headers["List-Unsubscribe"].startswith("<https://cars.example.com/")
    assert not NewsletterDelivery.objects.filter(subscriber=late).exists()
    assert item.deliveries.count() == 1  # Already inactive members never become delivery jobs.
    api_client.force_authenticate(staff_user)
    assert api_client.get(BASE + f"{item.pk}/").data["skipped_count"] == 1
    process_newsletter(item.pk)
    settings.NEWSLETTER_EMAIL_ENABLED = False
    process_newsletter(item.pk)
    item.refresh_from_db()
    assert item.status == "completed" and len(mail.outbox) == 1


def test_smtp_failure_is_uncertain_without_blind_retry(api_client, staff_user, configured, monkeypatch):
    NewsletterSubscriber.objects.create(email="safe@example.com")
    item = create(api_client, staff_user)
    def fail(*args, **kwargs):
        raise OSError("SMTP might already have accepted this message; secret must not leak")
    monkeypatch.setattr("django.core.mail.EmailMultiAlternatives.send", fail)
    process_newsletter(item.pk)
    item.refresh_from_db()
    assert item.status == "failed" and item.deliveries.get().status == "uncertain"
    assert "secret" not in str(api_client.get(BASE).data)
    assert api_client.post(BASE + f"{item.pk}/resume/").status_code == 202
    process_newsletter(item.pk)
    assert item.deliveries.count() == 1


def test_crash_recovery_skips_claimed_and_preserves_completed(api_client, staff_user, configured):
    first = NewsletterSubscriber.objects.create(email="first@example.com")
    second = NewsletterSubscriber.objects.create(email="second@example.com")
    item = create(api_client, staff_user)
    item.status = "sending"
    item.last_subscriber_id = first.pk
    item.lease_until = timezone.now() + timedelta(minutes=5)
    item.save()
    delivery = NewsletterDelivery.objects.create(campaign=item, subscriber=first, status="sending")
    process_newsletter(item.pk)
    assert not NewsletterDelivery.objects.filter(subscriber=second).exists()
    item.lease_until = timezone.now() - timedelta(seconds=1)
    item.save()
    assert api_client.post(BASE + f"{item.pk}/resume/").status_code == 202
    process_newsletter(item.pk)
    delivery.refresh_from_db(); item.refresh_from_db()
    assert delivery.status == "uncertain" and item.status == "review"
    assert len(mail.outbox) == 1 and mail.outbox[0].to == [second.email]


def test_broker_failure_can_resume_same_campaign(api_client, staff_user, configured, monkeypatch):
    api_client.force_authenticate(staff_user)
    def fail(pk):
        raise OSError("broker offline")
    monkeypatch.setattr("apps.operations.newsletter_views.enqueue_newsletter", fail)
    data = payload()
    assert api_client.post(BASE, data, format="json").status_code == 503
    item = NewsletterCampaign.objects.get()
    assert item.status == "failed"
    monkeypatch.setattr("apps.operations.newsletter_views.enqueue_newsletter", lambda pk: None)
    assert api_client.post(BASE, data, format="json").status_code == 202
    assert NewsletterCampaign.objects.count() == 1


def test_history_bounded_without_body_or_subscriber_tokens(api_client, staff_user, configured):
    NewsletterCampaign.objects.bulk_create([NewsletterCampaign(request_key=uuid4(), created_by=staff_user,
        subject=str(i), body="LONG PRIVATE BODY") for i in range(23)])
    api_client.force_authenticate(staff_user)
    first = api_client.get(BASE).data
    second = api_client.get(BASE + "?page=2").data
    assert len(first["results"]) == 20 and len(second["results"]) == 3
    assert first["next"] and second["previous"]
    assert "body" not in first["results"][0]
    assert "unsubscribe_token" not in str(first)


@pytest.mark.parametrize("url", ["", "http://example.com", "https://user:password@example.com", "https://example.com/?x=1", "https://example.com/path"])
def test_invalid_public_url_prevents_sends(api_client, staff_user, configured, settings, url):
    settings.NEWSLETTER_PUBLIC_URL = url
    api_client.force_authenticate(staff_user)
    assert api_client.post(BASE, payload(), format="json").status_code == 503


def test_real_smtp_protocol_using_local_capture_only(api_client, staff_user, configured, settings):
    captured = []
    class SMTP(socketserver.StreamRequestHandler):
        def handle(self):
            self.wfile.write(b"220 localhost test capture\r\n")
            while True:
                line = self.rfile.readline()
                if not line:
                    return
                command = line.upper()
                if command.startswith(b"EHLO") or command.startswith(b"HELO"):
                    self.wfile.write(b"250 localhost\r\n")
                elif command.startswith(b"DATA"):
                    self.wfile.write(b"354 send data\r\n")
                    chunks = []
                    while True:
                        line = self.rfile.readline()
                        if line in (b".\r\n", b""):
                            break
                        chunks.append(line)
                    captured.append(b"".join(chunks))
                    self.wfile.write(b"250 accepted\r\n")
                elif command.startswith(b"QUIT"):
                    self.wfile.write(b"221 bye\r\n")
                    return
                else:
                    self.wfile.write(b"250 OK\r\n")
    with socketserver.TCPServer(("127.0.0.1", 0), SMTP) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
            settings.EMAIL_HOST = "127.0.0.1"
            settings.EMAIL_PORT = server.server_address[1]
            settings.EMAIL_USE_TLS = settings.EMAIL_USE_SSL = False
            settings.EMAIL_HOST_USER = settings.EMAIL_HOST_PASSWORD = ""
            NewsletterSubscriber.objects.create(email="local-capture@example.com")
            item = create(api_client, staff_user)
            process_newsletter(item.pk)
            assert item.deliveries.get().status == "sent"
            assert len(captured) == 1
            assert b"List-Unsubscribe:" in captured[0] and b"multipart/alternative" in captured[0]
            process_newsletter(item.pk)
            assert len(captured) == 1
        finally:
            server.shutdown()
            thread.join(timeout=2)


def test_bounded_batches_release_worker_and_resume_without_duplicates(api_client, staff_user, configured, monkeypatch):
    for i in range(3):
        NewsletterSubscriber.objects.create(email=f"batch{i}@example.com")
    item = create(api_client, staff_user)
    queued = []
    monkeypatch.setattr("apps.operations.newsletter.enqueue_newsletter", lambda pk: queued.append(pk))
    monkeypatch.setattr("apps.operations.newsletter.process_newsletter", lambda pk: process_newsletter(pk, batch_size=2))
    deliver_newsletter.apply(args=[item.pk]).get()
    assert queued == [item.pk]
    item.refresh_from_db()
    assert item.status == "queued" and item.lease_until is None
    assert item.deliveries.count() == 2
    deliver_newsletter.apply(args=[item.pk]).get()
    item.refresh_from_db()
    assert item.status == "completed" and len(mail.outbox) == 3
    assert item.deliveries.values("subscriber_id").distinct().count() == 3


def test_django_unsubscribe_route_has_privacy_headers(client, monkeypatch):
    from django.http import HttpResponse
    monkeypatch.setattr("config.frontend.render", lambda *args, **kwargs: HttpResponse("SPA"))
    response = client.get("/newsletter/unsubscribe?token=test")
    assert response.status_code == 200
    assert response["Referrer-Policy"] == "no-referrer"
    assert response["X-Robots-Tag"] == "noindex, nofollow"
