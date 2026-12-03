"""WebSocket permissions and HTTP-to-WebSocket message delivery."""

from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.conf import settings
from django.urls import reverse
from apps.accounts.tokens import AccessToken
import pytest

from apps.accounts.models import User
from apps.catalog.realtime import CHAT_PROTOCOL
from config.asgi import application
from tests.api.test_catalog_api import create_active_listing


def socket(token, origin=None):
    # The isolated browser server uses port 3001; unit-test origins must follow
    # the actual allowlist instead of assuming the development frontend port.
    if origin is None:
        origin = settings.CORS_ALLOWED_ORIGINS[0].encode()
    return WebsocketCommunicator(
        application,
        "/ws/catalog/messages/",
        headers=[(b"origin", origin)],
        subprotocols=[CHAT_PROTOCOL, token],
    )


@pytest.mark.api
@pytest.mark.django_db(transaction=True)
def test_only_authenticated_allowed_origins_connect(buyer_user):
    token = str(AccessToken.for_user(buyer_user))

    async def scenario():
        for client in (
            socket("invalid-token"),
            socket(token, b"http://another.example"),
        ):
            accepted, _ = await client.connect()
            assert not accepted
            await client.wait()

        client = socket(token)
        accepted, protocol = await client.connect()
        assert accepted and protocol == CHAT_PROTOCOL
        await client.disconnect()

    async_to_sync(scenario)()


@pytest.mark.api
@pytest.mark.django_db(transaction=True)
def test_http_message_is_pushed_only_to_the_two_participants(api_client, buyer_user):
    owner = User.objects.create_user(username="+989129999991", phone_number="+989129999991", role=User.Role.SELLER)
    stranger = User.objects.create_user(username="+989129999992", phone_number="+989129999992", role=User.Role.BUYER)
    listing = create_active_listing(owner)
    api_client.force_authenticate(user=buyer_user)
    created = api_client.post(reverse("catalog:listing-conversation-list"), {"listing_id": listing.pk})
    assert created.status_code == 201
    messages_url = reverse("catalog:listing-conversation-messages", args=[created.data["id"]])
    buyer_token = str(AccessToken.for_user(buyer_user))
    owner_token = str(AccessToken.for_user(owner))
    stranger_token = str(AccessToken.for_user(stranger))

    async def scenario():
        buyer_socket = socket(buyer_token)
        owner_socket = socket(owner_token)
        stranger_socket = socket(stranger_token)
        clients = (buyer_socket, owner_socket, stranger_socket)
        try:
            for client in clients:
                assert (await client.connect())[0]
            response = await sync_to_async(api_client.post, thread_sensitive=True)(
                messages_url, {"text": "آیا موجود است؟"}, format="json"
            )
            assert response.status_code == 201
            for client in (buyer_socket, owner_socket):
                event = await client.receive_json_from(timeout=2)
                assert event["type"] == "message.created"
                assert event["conversation_id"] == created.data["id"]
                assert event["message"]["id"] == response.data["id"]
                assert event["message"]["text"] == "آیا موجود است؟"
            assert await stranger_socket.receive_nothing(timeout=0.2)
            api_client.force_authenticate(user=owner)
            receipt = await sync_to_async(api_client.post, thread_sensitive=True)(
                reverse("catalog:listing-conversation-read", args=[created.data["id"]]),
                {"up_to_message_id": response.data["id"]}, format="json"
            )
            assert receipt.status_code == 200
            for client in (buyer_socket, owner_socket):
                event = await client.receive_json_from(timeout=2)
                assert event["type"] == "message.read"
                assert event["reader_id"] == owner.pk
                assert event["up_to_message_id"] == response.data["id"]
                assert event["read_at"]
            assert await stranger_socket.receive_nothing(timeout=0.2)
        finally:
            for client in clients:
                await client.disconnect()

    async_to_sync(scenario)()


@pytest.mark.api
@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('event_kind', ['message', 'read'])
def test_connected_account_stops_receiving_events_after_deactivation(api_client, buyer_user, event_kind):
    owner = User.objects.create_user(username='revocation-owner', role=User.Role.SELLER)
    listing = create_active_listing(owner)
    api_client.force_authenticate(buyer_user)
    created = api_client.post(reverse('catalog:listing-conversation-list'), {'listing_id': listing.pk})
    messages_url = reverse('catalog:listing-conversation-messages', args=[created.data['id']])
    first = api_client.post(messages_url, {'text': 'پرسش خصوصی'}, format='json')
    assert first.status_code == 201
    token = str(AccessToken.for_user(buyer_user))

    async def scenario():
        client = socket(token)
        try:
            assert (await client.connect())[0]
            await sync_to_async(User.objects.filter(pk=buyer_user.pk).update, thread_sensitive=True)(is_active=False)
            api_client.force_authenticate(owner)
            if event_kind == 'message':
                result = await sync_to_async(api_client.post, thread_sensitive=True)(messages_url, {'text': 'پاسخ محرمانه پس از لغو دسترسی'}, format='json')
                assert result.status_code == 201
            else:
                result = await sync_to_async(api_client.post, thread_sensitive=True)(
                    reverse('catalog:listing-conversation-read', args=[created.data['id']]),
                    {'up_to_message_id': first.data['id']}, format='json')
                assert result.status_code == 200
            output = await client.receive_output(timeout=2)
            assert output == {'type': 'websocket.close', 'code': 4401}
        finally:
            await client.disconnect()
    async_to_sync(scenario)()


@pytest.mark.api
@pytest.mark.django_db(transaction=True)
def test_idle_socket_closes_after_account_deactivation(buyer_user, monkeypatch):
    monkeypatch.setattr('apps.catalog.realtime.HEARTBEAT_INTERVAL', 0.01)
    token = str(AccessToken.for_user(buyer_user))

    async def scenario():
        client = socket(token)
        try:
            assert (await client.connect())[0]
            await sync_to_async(User.objects.filter(pk=buyer_user.pk).update, thread_sensitive=True)(is_active=False)
            for _ in range(5):
                output = await client.receive_output(timeout=2)
                if output['type'] == 'websocket.close':
                    assert output['code'] == 4401
                    break
                import json
                assert json.loads(output['text']) == {'type': 'ping'}
            else:
                raise AssertionError('Disabled idle account retained its socket')
        finally:
            await client.disconnect()
    async_to_sync(scenario)()
