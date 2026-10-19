import pytest
from django.urls import reverse
from django.utils import timezone
from datetime import timedelta
from apps.accounts.models import OtpChallenge

pytestmark = [pytest.mark.api, pytest.mark.django_db]


def reset_payload(user, code, password="NewStrong-Pass-982!"):
    return {"phone_number": user.phone_number, "otp": code,
            "new_password": password, "password_confirmation": password}


def request_reset(client, user, outbox):
    response = client.post(reverse("accounts:password-reset-request"),
                           {"phone_number": user.phone_number}, format="json")
    assert response.status_code == 202
    return outbox.latest_code("password_reset")


def test_rejected_password_keeps_otp_for_retry(api_client, buyer_user, otp_outbox, settings):
    settings.AUTH_PASSWORD_VALIDATORS = [
        {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}}
    ]
    code = request_reset(api_client, buyer_user, otp_outbox)
    response = api_client.post(reverse("accounts:password-reset-confirm"),
                               reset_payload(buyer_user, code, "Short-123"), format="json")
    assert response.status_code == 400
    assert OtpChallenge.objects.get(phone_number=buyer_user.phone_number, purpose="password_reset").consumed_at is None
    response = api_client.post(reverse("accounts:password-reset-confirm"), reset_payload(buyer_user, code), format="json")
    assert response.status_code == 200
    buyer_user.refresh_from_db()
    assert buyer_user.check_password("NewStrong-Pass-982!")
    assert api_client.post(reverse("accounts:password-reset-confirm"), reset_payload(buyer_user, code), format="json").status_code == 400


def test_expired_reset_code_cannot_change_password(api_client, buyer_user, otp_outbox):
    code = request_reset(api_client, buyer_user, otp_outbox)
    OtpChallenge.objects.filter(phone_number=buyer_user.phone_number).update(expires_at=timezone.now()-timedelta(seconds=1))
    response = api_client.post(reverse("accounts:password-reset-confirm"), reset_payload(buyer_user, code), format="json")
    assert response.status_code == 400
    buyer_user.refresh_from_db()
    assert not buyer_user.has_usable_password()


def test_persian_login_code_is_accepted_once(api_client, buyer_user, otp_outbox):
    assert api_client.post(reverse("accounts:login-request-otp"), {"phone_number": buyer_user.phone_number}, format="json").status_code == 202
    code = otp_outbox.latest_code("login").translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
    payload = {"phone_number": buyer_user.phone_number, "otp": code}
    response = api_client.post(reverse("accounts:login-verify-otp"), payload, format="json")
    assert response.status_code == 200
    assert response.data["user"]["id"] == buyer_user.id
    assert api_client.post(reverse("accounts:login-verify-otp"), payload, format="json").status_code == 400
