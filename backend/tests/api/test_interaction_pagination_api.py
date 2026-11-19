from datetime import timedelta
from urllib.parse import urlsplit
import pytest
from django.utils import timezone
from apps.catalog.models import ListingConversation, ListingMessage
from apps.service_requests.models import ListingVisitRequest
from tests.api.test_catalog_api import create_active_listing

pytestmark = [pytest.mark.api, pytest.mark.django_db]


def test_conversation_and_message_pages_are_bounded_and_private(api_client, buyer_user, staff_user):
    conversations = []
    for index in range(25):
        listing = create_active_listing(staff_user, model_name=f"Pagination {index}")
        conversations.append(ListingConversation.objects.create(listing=listing, listing_title=listing.model_name, buyer=buyer_user, owner=staff_user))
    api_client.force_authenticate(buyer_user)
    base = "/api/v1/catalog/conversations/"
    first, second = (api_client.get(base, {"page": page, "page_size": 20}) for page in (1, 2))
    assert len(first.data["results"]) == 20 and first.data["next"]
    assert len(second.data["results"]) == 5 and second.data["previous"]
    assert not ({row["id"] for row in first.data["results"]} & {row["id"] for row in second.data["results"]})
    conversation = conversations[0]
    ListingMessage.objects.bulk_create([ListingMessage(conversation=conversation, sender=staff_user, text=f"message {index}") for index in range(105)])
    ids = []
    for page, expected in ((1, 50), (2, 50), (3, 5)):
        response = api_client.get(base + f"{conversation.pk}/messages/", {"page": page, "page_size": 50})
        assert response.status_code == 200 and len(response.data["results"]) == expected
        ids.extend(row["id"] for row in response.data["results"])
    assert len(ids) == len(set(ids)) == 105
    api_client.force_authenticate(None)
    assert api_client.get(base).status_code == 401
    assert api_client.get(base + f"{conversation.pk}/messages/").status_code == 401


def test_visit_cursor_navigation_and_updates_preserve_private_pages(api_client, buyer_user, staff_user):
    listing = create_active_listing(staff_user)
    ListingVisitRequest.objects.bulk_create([
        ListingVisitRequest(listing=listing, requester=buyer_user, contact_name=f"Guest {index}", contact_phone=buyer_user.phone_number, scheduled_for=timezone.now() + timedelta(days=index + 2))
        for index in range(25)
    ])
    for actor, endpoint in ((buyer_user, "mine"), (staff_user, "managed")):
        api_client.force_authenticate(actor)
        base = f"/api/v1/service-requests/visits/{endpoint}/"
        first = api_client.get(base, {"page_size": 20})
        assert len(first.data["results"]) == 20
        parsed = urlsplit(first.data["next"])
        second = api_client.get(parsed.path + "?" + parsed.query)
        assert len(second.data["results"]) == 5 and second.data["previous"]
        reverse = urlsplit(second.data["previous"])
        previous = api_client.get(reverse.path + "?" + reverse.query)
        assert [row["id"] for row in previous.data["results"]] == [row["id"] for row in first.data["results"]]
    api_client.force_authenticate(buyer_user)
    assert len(api_client.get("/api/v1/service-requests/visits/managed/").data["results"]) == 0
    api_client.force_authenticate(staff_user)
    assert len(api_client.get("/api/v1/service-requests/visits/mine/").data["results"]) == 0
