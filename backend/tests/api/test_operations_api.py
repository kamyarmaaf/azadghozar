from datetime import timedelta
from io import BytesIO
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from rest_framework.exceptions import ValidationError
from apps.accounts.models import User
from apps.catalog.models import VehicleListing, VehicleListingImage
from apps.operations.models import ListingActivity, Notification, NewsletterSubscriber, OrganizationCase
from apps.service_requests.models import ServiceRequest
from apps.service_requests.services import update_service_request
from apps.service_requests.providers import get_provider, ProviderUnavailable
from tests.api.test_catalog_api import create_active_listing, listing_payload

pytestmark = [pytest.mark.api, pytest.mark.django_db]
BASE = "/api/v1/operations/"


def test_management_requires_staff(api_client, buyer_user):
    for route in ("articles/", "videos/", "faqs/", "banners/", "settings/"):
        assert api_client.get(BASE + route).status_code in (401, 403)
        api_client.force_authenticate(buyer_user)
        assert api_client.get(BASE + route).status_code == 403


@pytest.mark.django_db(transaction=True)
def test_homepage_slides_support_video_and_image_and_publish_in_order(api_client, staff_user, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(staff_user)
    route = BASE + "banners/"
    assert api_client.post(route, {"title": "Empty slide"}, format="multipart").status_code == 400
    invalid = SimpleUploadedFile("bad.mp4", b"invalid video", content_type="video/mp4")
    assert api_client.post(route, {"title": "Invalid slide", "video": invalid}, format="multipart").status_code == 400

    video = SimpleUploadedFile("slide.mp4", b"\x00\x00\x00\x18ftypisom", content_type="video/mp4")
    created = api_client.post(route, {"title": "Video slide", "video": video, "sort_order": 2}, format="multipart")
    assert created.status_code == 201, created.data
    assert created.data["image"] is None and created.data["video"].endswith("/slide.mp4")
    detail = f"{route}{created.data['id']}/"
    assert api_client.get(BASE + "public/").data["banners"] == []
    assert api_client.patch(detail, {"is_published": True}, format="json").status_code == 200
    assert api_client.patch(detail, {"remove_video": True}, format="json").status_code == 400

    with BytesIO() as buffer:
        Image.new("RGB", (2, 2)).save(buffer, format="PNG")
        image = SimpleUploadedFile("slide.png", buffer.getvalue(), content_type="image/png")
    image_slide = api_client.post(route, {"title": "Image slide", "image": image, "sort_order": 1, "is_published": True}, format="multipart")
    assert image_slide.status_code == 201, image_slide.data
    api_client.force_authenticate(None)
    slides = api_client.get(BASE + "public/").data["banners"]
    assert [slide["title"] for slide in slides] == ["Image slide", "Video slide"]
    assert slides[0]["video"] is None and slides[1]["video"].endswith("/slide.mp4")


def test_cms_create_publish_update(api_client, staff_user):
    api_client.force_authenticate(staff_user)
    response = api_client.post(BASE + "faqs/", {"question": "سؤال جدید", "answer": "پاسخ", "category": "general", "is_published": False}, format="json")
    assert response.status_code == 201, response.data
    pk = response.data["id"]
    response = api_client.patch(BASE + f"faqs/{pk}/", {"is_published": True, "answer": "پاسخ اصلاح‌شده"}, format="json")
    assert response.status_code == 200
    api_client.force_authenticate(None)
    from apps.content.models import FrequentlyAskedQuestion
    assert FrequentlyAskedQuestion.objects.get(pk=pk).is_published


def test_settings_public_stats_and_disabled_newsletter(api_client, staff_user):
    create_active_listing(staff_user)
    api_client.force_authenticate(staff_user)
    result = api_client.patch(BASE + "settings/", {"announcement": "اطلاعیه", "newsletter_enabled": False}, format="json")
    assert result.status_code == 200
    api_client.force_authenticate(None)
    public = api_client.get(BASE + "public/")
    assert public.status_code == 200
    assert public.data["stats"]["active_listings"] == 1
    assert public.data["settings"]["announcement"] == "اطلاعیه"
    assert all(not p["enabled"] for p in public.data["providers"].values())
    assert api_client.post(BASE + "newsletter/", {"email": "test@example.com", "consent": True}, format="json").status_code == 409


def test_newsletter_consent_dedup_and_unsubscribe(api_client):
    assert api_client.post(BASE + "newsletter/", {"email": "test@example.com", "consent": False}, format="json").status_code == 400
    for email in ("TEST@example.com", "test@example.com"):
        assert api_client.post(BASE + "newsletter/", {"email": email, "consent": True}, format="json").status_code == 202
    assert NewsletterSubscriber.objects.count() == 1
    item = NewsletterSubscriber.objects.get()
    assert api_client.post(BASE + f"newsletter/unsubscribe/{item.unsubscribe_token}/").status_code == 200
    item.refresh_from_db()
    assert not item.is_active


def test_history_is_private_deduped_and_clearable(api_client, buyer_user, staff_user):
    listing = create_active_listing(staff_user)
    VehicleListingImage.objects.create(listing=listing, file="listings/example.webp", sort_order=0)
    api_client.force_authenticate(buyer_user)
    url = reverse("catalog:vehicle-listing-detail", args=[listing.pk])
    assert api_client.get(url).status_code == 200
    assert api_client.get(url).status_code == 200
    assert ListingActivity.objects.filter(kind="view").count() == 1
    data = api_client.get(BASE + "history/").data
    assert data["results"][0]["id"] == listing.pk
    assert data["results"][0]["cover_image"].endswith("example.webp")
    api_client.force_authenticate(staff_user)
    assert api_client.get(BASE + "history/").data["count"] == 0
    api_client.force_authenticate(buyer_user)
    assert api_client.delete(BASE + "history/clear/").status_code == 204
    assert api_client.get(BASE + "history/").data["count"] == 0
    assert ListingActivity.objects.count() == 1


def test_analytics_never_leaks_other_owners(api_client, buyer_user, staff_user):
    mine = create_active_listing(buyer_user)
    other = create_active_listing(staff_user)
    ListingActivity.objects.create(listing=mine, kind="contact")
    ListingActivity.objects.create(listing=other, kind="view")
    api_client.force_authenticate(buyer_user)
    response = api_client.get(BASE + "analytics/")
    assert response.status_code == 200, response.data
    assert response.data["totals"] == {"views": 0, "contacts": 1}


def test_notifications_are_private(api_client, buyer_user, staff_user):
    own = Notification.objects.create(user=buyer_user, title="اعلان", body="توضیح کامل اعلان")
    other = Notification.objects.create(user=staff_user, title="محرمانه")
    api_client.force_authenticate(buyer_user)
    assert api_client.get(BASE + "notifications/").data["count"] == 1
    detail = api_client.get(BASE + f"notifications/{own.pk}/")
    assert detail.status_code == 200
    assert detail.data["body"] == "توضیح کامل اعلان"
    assert api_client.get(BASE + f"notifications/{other.pk}/").status_code == 404
    assert api_client.patch(BASE + f"notifications/{other.pk}/", {"is_read": True}, format="json").status_code == 404
    assert api_client.patch(BASE + f"notifications/{own.pk}/", {"is_read": True, "title": "تغییر جعلی"}, format="json").status_code == 200
    own.refresh_from_db()
    assert own.is_read and own.title == "اعلان"


def test_service_notification_details_belong_only_to_the_requester(api_client, buyer_user, staff_user):
    from apps.service_requests.models import ServiceRequest, ServiceRequestEvent
    item = ServiceRequest.objects.create(
        requester=buyer_user, service_type="consultation", contact_name="کاربر تست",
        contact_phone="+989121234567", vehicle_type="سواری", admin_note="لطفاً مدل خودرو را اعلام کنید.",
    )
    event = ServiceRequestEvent.objects.create(service_request=item, from_status="new", to_status="reviewing", note=item.admin_note)
    notice = Notification.objects.get(service_event=event)
    api_client.force_authenticate(buyer_user)
    detail = api_client.get(BASE + f"notifications/{notice.pk}/")
    assert detail.status_code == 200
    assert detail.data["service_request"]["id"] == str(item.public_id)
    assert detail.data["service_request"]["admin_note"] == item.admin_note
    assert detail.data["body"] == item.admin_note
    item.requester = staff_user
    item.save(update_fields=["requester"])
    assert api_client.get(BASE + f"notifications/{notice.pk}/").data["service_request"] is None


def test_cases_are_private_and_review_requires_role(api_client, buyer_user, staff_user):
    api_client.force_authenticate(buyer_user)
    response = api_client.post(BASE + "cases/", {"subject": "گزارش", "description": "توضیحات", "status": "resolved"}, format="json")
    assert response.status_code == 201
    pk = response.data["id"]
    assert response.data["status"] == "new"
    own_cases = api_client.get(BASE + "cases/")
    assert own_cases.status_code == 200
    assert [(item["id"], item["status"]) for item in own_cases.data["results"]] == [(pk, "new")]
    assert "requester_id" not in own_cases.data["results"][0]
    assert api_client.get(BASE + "organization/").status_code == 403
    api_client.force_authenticate(staff_user)
    assert api_client.get(BASE + "cases/").data["count"] == 0
    review_queue = api_client.get(BASE + "organization/")
    assert review_queue.status_code == 200
    case = review_queue.data["results"][0]
    assert (case["id"], case["requester_id"], case["requester_name"]) == (pk, buyer_user.pk, buyer_user.get_full_name())
    assert api_client.patch(BASE + f"organization/{pk}/", {"status": "resolved"}, format="json").status_code == 400
    assert api_client.patch(BASE + f"organization/{pk}/", {"status": "resolved", "response": "بررسی شد"}, format="json").status_code == 200
    assert Notification.objects.filter(user=buyer_user).exists()
    assert OrganizationCase.objects.get(pk=pk).reviewed_by_id == staff_user.pk
    api_client.force_authenticate(buyer_user)
    reviewed_case = api_client.get(BASE + "cases/").data["results"][0]
    assert (reviewed_case["id"], reviewed_case["status"], reviewed_case["response"]) == (pk, "resolved", "بررسی شد")


def test_scheduling_checks_future_expert_conflicts_and_notifies(buyer_user, staff_user):
    expert = User.objects.create_user(username="expert-schedule", role="expert")
    first = ServiceRequest.objects.create(requester=buyer_user, service_type="inspection", contact_name="کاربر", contact_phone="+989121111111")
    second = ServiceRequest.objects.create(requester=buyer_user, service_type="inspection", contact_name="کاربر", contact_phone="+989121111111")
    future = timezone.now() + timedelta(days=2)
    with pytest.raises(ValidationError):
        update_service_request(request_id=first.pk, changes={"scheduled_for": future}, actor=staff_user)
    update_service_request(request_id=first.pk, changes={"assigned_expert": expert, "scheduled_for": future}, actor=staff_user)
    with pytest.raises(ValidationError):
        update_service_request(request_id=second.pk, changes={"assigned_expert": expert, "scheduled_for": future + timedelta(minutes=30)}, actor=staff_user)
    assert Notification.objects.filter(user=buyer_user).count() == 1


def test_discount_validated_and_exposed(api_client, buyer_user):
    buyer_user.role = "seller"
    buyer_user.save(update_fields=["role"])
    api_client.force_authenticate(buyer_user)
    assert api_client.post('/api/v1/catalog/listing-plan/').status_code == 200
    payload = listing_payload()
    payload["original_price"] = payload["price"] - 1
    response = api_client.post(reverse("catalog:vehicle-listing-list"), payload, format="multipart")
    assert response.status_code == 400
    assert "original_price" in response.data
    payload = listing_payload()
    payload["original_price"] = payload["price"] + 1000
    response = api_client.post(reverse("catalog:vehicle-listing-list"), payload, format="multipart")
    assert response.status_code == 201, response.data
    assert response.data["original_price"] == payload["original_price"]


def test_provider_has_no_fake_success():
    with pytest.raises(ProviderUnavailable):
        get_provider("insurance")


def test_organization_permits_and_directory_access(api_client, buyer_user):
    from apps.businesses.models import BusinessProfile
    from apps.operations.models import OrganizationPermit
    business = BusinessProfile.objects.create(owner=buyer_user, name="Test business", slug="test-business")
    api_client.force_authenticate(buyer_user)
    assert api_client.get(BASE + "permits/").status_code == 403
    org = User.objects.create_user(username="org-reviewer", role="org")
    api_client.force_authenticate(org)
    schema = api_client.options(BASE + "permits/")
    assert schema.status_code == 200
    assert "business" in schema.data["actions"]["POST"]
    response = api_client.post(BASE + "permits/", {"business": business.pk, "reference": "DOC-1", "issuer": "Manual review", "status": "reviewing"}, format="json")
    assert response.status_code == 201, response.data
    assert OrganizationPermit.objects.get().reviewed_by == org
    directory = api_client.get(BASE + "organization/businesses/")
    assert directory.status_code == 200
    assert directory.data["results"][0]["id"] == business.pk
    assert "phone" not in directory.data["results"][0]


def test_newsletter_rate_limits_authenticated_users(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    for _ in range(10):
        assert api_client.post(BASE + "newsletter/", {"email": "limit@example.com", "consent": True}, format="json").status_code == 202
    assert api_client.post(BASE + "newsletter/", {"email": "limit@example.com", "consent": True}, format="json").status_code == 429


def test_notification_count_and_bulk_read_are_private_and_bounded(api_client, buyer_user, staff_user):
    first = Notification.objects.create(user=buyer_user, title="First")
    second = Notification.objects.create(user=buyer_user, title="Second")
    other = Notification.objects.create(user=staff_user, title="Private")
    counter = BASE + "notifications/unread-count/"
    bulk = BASE + "notifications/read-all/"
    assert api_client.get(counter).status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(counter).data["unread_count"] == 2
    assert api_client.patch(bulk, {}, format="json").status_code == 400
    response = api_client.patch(bulk, {"up_to_id": first.pk}, format="json")
    assert response.status_code == 200
    assert response.data == {"updated": 1, "unread_count": 1}
    first.refresh_from_db()
    second.refresh_from_db()
    other.refresh_from_db()
    assert first.is_read and not second.is_read and not other.is_read
    repeated = api_client.patch(bulk, {"up_to_id": first.pk}, format="json")
    assert repeated.data["updated"] == 0
    api_client.patch(BASE + f"notifications/{second.pk}/", {"is_read": True}, format="json")
    assert api_client.get(counter).data["unread_count"] == 0
    api_client.force_authenticate(staff_user)
    assert api_client.get(counter).data["unread_count"] == 1


def test_unchanged_case_review_does_not_duplicate_notice(api_client, buyer_user, staff_user):
    item = OrganizationCase.objects.create(requester=buyer_user, subject="Case", description="Details")
    api_client.force_authenticate(staff_user)
    url = BASE + f"organization/{item.pk}/"
    payload = {"status": "resolved", "response": "Reviewed"}
    assert api_client.patch(url, payload, format="json").status_code == 200
    assert api_client.patch(url, payload, format="json").status_code == 200
    assert Notification.objects.filter(user=buyer_user).count() == 1
    assert api_client.patch(url, {**payload, "response": "Updated response"}, format="json").status_code == 200
    assert Notification.objects.filter(user=buyer_user).count() == 2


def test_notification_and_history_pages_are_bounded_private_and_navigation_is_real(api_client, buyer_user, staff_user):
    Notification.objects.bulk_create([Notification(user=buyer_user, title=f"Paged notice {i}") for i in range(25)])
    Notification.objects.create(user=staff_user, title="Private outsider")
    for index in range(25):
        listing = create_active_listing(staff_user, model_name=f"History {index}")
        ListingActivity.objects.create(listing=listing, user=buyer_user, kind="view")
    api_client.force_authenticate(buyer_user)
    for resource in ("notifications", "history"):
        first = api_client.get(BASE + resource + "/")
        second = api_client.get(BASE + resource + "/?page=2")
        assert first.status_code == second.status_code == 200
        assert first.data["count"] == second.data["count"] == 25
        assert len(first.data["results"]) == 20
        assert len(second.data["results"]) == 5
        assert first.data["next"] and not first.data["previous"]
        assert second.data["previous"] and not second.data["next"]
        assert not ({row["id"] for row in first.data["results"]} & {row["id"] for row in second.data["results"]})
    api_client.force_authenticate(staff_user)
    assert api_client.post(BASE + "notifications/", {"title": "Broadcast"}, format="json").status_code == 405
