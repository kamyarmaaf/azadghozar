from io import BytesIO
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from PIL import Image
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile

pytestmark = [pytest.mark.api, pytest.mark.django_db]


def business(kind="gallery"):
    owner = User.objects.create_user(username="profile-owner", role=kind, business_name="Original", business_phone="02188776655", province="تهران", city="تهران", address="Main street")
    profile = BusinessProfile.objects.create(owner=owner, name="Original", kind=kind, slug="profile-business", phone="02188776655", province="تهران", city="تهران", address="Main street", postal_code="1234567890", license_number="L1", license_issuer="Guild", national_id="12345678901", company_registration_number="REG1", authorized_representative_name="Agent", import_license_number="IMP1", import_license_issuer="Ministry", represented_brands=["Toyota"], verification_status="verified")
    return owner, profile


def image(name="photo.png"):
    buf = BytesIO()
    Image.new("RGB", (300, 200), "gold").save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


@pytest.mark.parametrize("kind", ["gallery", "agency"])
def test_business_edit_syncs_owner_and_reload_without_changing_kind(api_client, kind):
    owner, profile = business(kind)
    api_client.force_authenticate(owner)
    url = reverse("businesses:my-business")
    response = api_client.patch(url, {"name": "Updated", "phone": "+98 (21) 8877-6655", "postal_code": "۱۲۳۴۵۶۷۸۹۰"}, format="json")
    assert response.status_code == 200
    assert response.data["kind"] == kind
    assert response.data["verification_status"] == "pending"
    assert response.data["postal_code"] == "1234567890"
    owner.refresh_from_db()
    assert owner.business_name == "Updated"
    assert owner.business_phone == "02188776655"
    assert api_client.get(url).data["name"] == "Updated"
    assert api_client.get(reverse("accounts:me")).data["business_name"] == "Updated"
    assert api_client.get(reverse("businesses:business-detail", kwargs={"slug": profile.slug})).status_code == 404


def test_description_and_media_stay_public_without_clearing_verification(api_client, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    owner, profile = business()
    api_client.force_authenticate(owner)
    assert api_client.patch(reverse("businesses:my-business"), {"description": "Public description"}, format="json").status_code == 200
    assert api_client.patch(reverse("accounts:me"), {"business_logo": image()}, format="multipart").status_code == 200
    api_client.force_authenticate(None)
    response = api_client.get(reverse("businesses:business-detail", kwargs={"slug": profile.slug}))
    assert response.status_code == 200
    assert response.data["description"] == "Public description"
    assert response.data["logo"]
    assert "license_number" not in response.data


def test_media_does_not_overwrite_existing_business_text_and_replacement_cleans_old_file(api_client, tmp_path, settings, django_capture_on_commit_callbacks):
    settings.MEDIA_ROOT = tmp_path
    owner, profile = business()
    profile.name = "Canonical public name"
    profile.description = "Canonical description"
    profile.save()
    api_client.force_authenticate(owner)
    url = reverse("accounts:me")
    assert api_client.patch(url, {"business_cover": image()}, format="multipart").status_code == 200
    owner.refresh_from_db()
    old = owner.business_cover.name
    with django_capture_on_commit_callbacks(execute=True):
        assert api_client.patch(url, {"business_cover": image("second.png")}, format="multipart").status_code == 200
    owner.refresh_from_db(); profile.refresh_from_db()
    assert profile.name == "Canonical public name"
    assert profile.description == "Canonical description"
    assert profile.verification_status == "verified"
    assert owner.business_cover.storage.exists(owner.business_cover.name)
    assert not owner.business_cover.storage.exists(old)


@pytest.mark.parametrize("payload", [{"phone": "invalid"}, {"phone": "123"}, {"postal_code": "123"}])
def test_invalid_business_contact_does_not_partially_save(api_client, payload):
    owner, profile = business()
    api_client.force_authenticate(owner)
    response = api_client.patch(reverse("businesses:my-business"), {"name": "Should not save", **payload}, format="json")
    assert response.status_code == 400
    profile.refresh_from_db(); owner.refresh_from_db()
    assert profile.name == owner.business_name == "Original"


def test_account_contact_validates_and_normalizes_phone(api_client):
    owner, profile = business()
    api_client.force_authenticate(owner)
    url = reverse("accounts:me")
    assert api_client.patch(url, {"business_phone": "nonsense"}, format="json").status_code == 400
    assert api_client.patch(url, {"business_phone": "۰۲۱۸۸۷۷۶۶۵۵"}, format="json").status_code == 200
    assert api_client.get(url).data["business_phone"] == "02188776655"
