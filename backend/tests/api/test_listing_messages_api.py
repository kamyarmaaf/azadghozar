import pytest
from django.urls import reverse

from apps.accounts.models import User
from apps.catalog.models import ListingConversation, ListingMessage, VehicleListing
from tests.api.test_catalog_api import create_active_listing


def other_user(phone):
    return User.objects.create_user(username=phone, phone_number=phone, role=User.Role.BUYER)


@pytest.mark.api
@pytest.mark.django_db
def test_listing_conversation_is_private_and_persistent(api_client, buyer_user):
    owner = other_user("+989129999999")
    stranger = other_user("+989128888888")
    listing = create_active_listing(owner)
    endpoint = reverse("catalog:listing-conversation-list")

    assert api_client.post(endpoint, {"listing_id": listing.pk}, format="json").status_code == 401
    api_client.force_authenticate(user=buyer_user)
    opened = api_client.post(endpoint, {"listing_id": listing.pk}, format="json")
    assert opened.status_code == 201
    again = api_client.post(endpoint, {"listing_id": listing.pk}, format="json")
    assert again.status_code == 200
    assert opened.data["id"] == again.data["id"]
    assert ListingConversation.objects.count() == 1
    messages_url = reverse("catalog:listing-conversation-messages", args=[opened.data["id"]])
    assert api_client.post(messages_url, {"text": "   "}, format="json").status_code == 400
    sent = api_client.post(messages_url, {"text": "  سلام، خودرو موجود است؟  "}, format="json")
    assert sent.status_code == 201
    assert sent.data["text"] == "سلام، خودرو موجود است؟"
    assert api_client.get(messages_url).data["results"][0]["text"] == sent.data["text"]

    api_client.force_authenticate(user=stranger)
    assert api_client.get(endpoint).data["count"] == 0
    assert api_client.get(messages_url).status_code == 404
    assert api_client.post(messages_url, {"text": "مزاحم"}, format="json").status_code == 404
    assert ListingMessage.objects.count() == 1

    api_client.force_authenticate(user=owner)
    assert api_client.get(endpoint).data["results"][0]["last_message_text"] == "سلام، خودرو موجود است؟"
    reply = api_client.post(messages_url, {"text": "بله، موجود است."}, format="json")
    assert reply.status_code == 201
    assert reply.data["sender_id"] == owner.pk
    assert api_client.get(messages_url).data["count"] == 2


@pytest.mark.api
@pytest.mark.django_db
def test_messages_respect_listing_status_contact_choice_and_ownership(api_client, buyer_user):
    owner = other_user("+989127777777")
    listing = create_active_listing(owner)
    endpoint = reverse("catalog:listing-conversation-list")
    api_client.force_authenticate(user=owner)
    assert api_client.post(endpoint, {"listing_id": listing.pk}, format="json").status_code == 400

    api_client.force_authenticate(user=buyer_user)
    listing.status = VehicleListing.Status.PENDING
    listing.save(update_fields=["status"])
    assert api_client.post(endpoint, {"listing_id": listing.pk}, format="json").status_code == 400
    listing.status = VehicleListing.Status.ACTIVE
    listing.contact_preference = VehicleListing.ContactPreference.PHONE
    listing.save(update_fields=["status", "contact_preference"])
    assert api_client.post(endpoint, {"listing_id": listing.pk}, format="json").status_code == 400
    listing.contact_preference = VehicleListing.ContactPreference.CHAT
    listing.save(update_fields=["contact_preference"])
    opened = api_client.post(endpoint, {"listing_id": listing.pk}, format="json")
    assert opened.status_code == 201
    messages_url = reverse("catalog:listing-conversation-messages", args=[opened.data["id"]])
    api_client.force_authenticate(user=owner)
    assert api_client.post(messages_url, {"text": "شروع نابه‌جا"}, format="json").status_code == 403

    api_client.force_authenticate(user=buyer_user)
    assert api_client.post(messages_url, {"text": "سلام"}, format="json").status_code == 201
    listing.status = VehicleListing.Status.SOLD
    listing.save(update_fields=["status"])
    assert api_client.post(endpoint, {"listing_id": listing.pk}, format="json").status_code == 200
    assert api_client.post(messages_url, {"text": "متشکرم"}, format="json").status_code == 201


@pytest.mark.api
@pytest.mark.django_db
def test_retry_key_saves_one_message_and_one_broadcast(api_client, buyer_user, django_capture_on_commit_callbacks):
    from uuid import uuid4

    owner = other_user("+989129999881")
    listing = create_active_listing(owner)
    api_client.force_authenticate(buyer_user)
    opened = api_client.post(reverse("catalog:listing-conversation-list"), {"listing_id": listing.pk})
    url = reverse("catalog:listing-conversation-messages", args=[opened.data["id"]])
    payload = {"text": "Retry this message", "client_message_id": str(uuid4())}
    with django_capture_on_commit_callbacks() as callbacks:
        first = api_client.post(url, payload, format="json")
        replay = api_client.post(url, payload, format="json")
    assert first.status_code == 201
    assert replay.status_code == 200
    assert first.data["id"] == replay.data["id"]
    assert len(callbacks) == 1
    assert ListingMessage.objects.count() == 1
    assert api_client.post(url, {**payload, "text": "Different text"}, format="json").status_code == 409
    assert ListingMessage.objects.count() == 1


@pytest.mark.api
@pytest.mark.django_db
def test_read_receipts_are_private_and_stop_at_displayed_message(api_client, buyer_user):
    owner = other_user("+989129999882")
    stranger = other_user("+989129999883")
    listing = create_active_listing(owner)
    api_client.force_authenticate(buyer_user)
    endpoint = reverse("catalog:listing-conversation-list")
    conversation = api_client.post(endpoint, {"listing_id": listing.pk}).data
    messages_url = reverse("catalog:listing-conversation-messages", args=[conversation["id"]])
    read_url = reverse("catalog:listing-conversation-read", args=[conversation["id"]])
    first = api_client.post(messages_url, {"text": "First"}, format="json").data
    second = api_client.post(messages_url, {"text": "Second"}, format="json").data
    assert api_client.get(endpoint).data["results"][0]["unread_count"] == 0
    api_client.force_authenticate(stranger)
    assert api_client.post(read_url, {"up_to_message_id": first["id"]}, format="json").status_code == 404
    api_client.force_authenticate(owner)
    assert api_client.get(endpoint).data["results"][0]["unread_count"] == 2
    assert api_client.post(read_url, {"up_to_message_id": 99999999}, format="json").status_code == 400
    assert api_client.post(read_url, {"up_to_message_id": first["id"]}, format="json").status_code == 200
    assert api_client.get(endpoint).data["results"][0]["unread_count"] == 1
    assert ListingMessage.objects.get(pk=first["id"]).read_at is not None
    assert ListingMessage.objects.get(pk=second["id"]).read_at is None
    reply = api_client.post(messages_url, {"text": "Reply"}, format="json").data
    api_client.force_authenticate(buyer_user)
    assert api_client.get(endpoint).data["results"][0]["unread_count"] == 1
    reopened = api_client.post(endpoint, {"listing_id": listing.pk})
    assert reopened.data["unread_count"] == 1
    assert api_client.post(read_url, {"up_to_message_id": reply["id"]}, format="json").status_code == 200
    assert ListingMessage.objects.get(pk=second["id"]).read_at is None
    assert ListingMessage.objects.get(pk=reply["id"]).read_at is not None
