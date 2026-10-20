from uuid import uuid4
import pytest
from django.db import IntegrityError, transaction
from apps.accounts.models import User
from apps.operations.models import Notification, NotificationBroadcast
from apps.operations.tasks import process_broadcast_batch

pytestmark = [pytest.mark.api, pytest.mark.django_db]
BASE = "/api/v1/operations/notification-broadcasts/"


@pytest.fixture
def enqueue(monkeypatch):
    calls = []
    monkeypatch.setattr("apps.operations.tasks.enqueue_broadcast", lambda pk: calls.append(pk))
    return calls


def payload(title="اعلان همگانی آزمایشی"):
    return {"request_key": str(uuid4()), "title": title}


def test_broadcast_endpoints_are_staff_only(api_client, buyer_user):
    for user in (None, buyer_user):
        api_client.force_authenticate(user)
        for path, method in ((BASE, "get"), (BASE, "post"), (BASE + "audience/", "get"), (BASE + "1/retry/", "post")):
            assert getattr(api_client, method)(path, payload() if method == "post" else {}, format="json").status_code in (401, 403)
    assert NotificationBroadcast.objects.count() == 0


def test_create_validates_text_and_reuses_idempotency_key(api_client, staff_user, enqueue):
    api_client.force_authenticate(staff_user)
    for data in (payload("   "), payload("x" * 251), {"title": "test"}, {"title": "test", "request_key": "bad"}):
        assert api_client.post(BASE, data, format="json").status_code == 400
    data = payload("  عنوان واقعی  ")
    first = api_client.post(BASE, data, format="json")
    assert first.status_code == 202
    assert first.data["title"] == "عنوان واقعی"
    assert Notification.objects.count() == 0  # HTTP never fans out synchronously
    assert api_client.post(BASE, data, format="json").status_code == 202
    assert NotificationBroadcast.objects.count() == 1
    assert len(enqueue) == 2  # requeue safely if a previous process died before publishing
    assert api_client.post(BASE, {**data, "title": "Different"}, format="json").status_code == 409


def test_batched_delivery_resumes_without_duplicate_or_inactive_or_future_users(api_client, staff_user, buyer_user, enqueue):
    User.objects.create(username="active-broadcast", phone_number="+989120000777", is_active=True)
    inactive = User.objects.create(username="inactive-broadcast", phone_number="+989120000778", is_active=False)
    expected = set(User.objects.filter(is_active=True).values_list("id", flat=True))
    api_client.force_authenticate(staff_user)
    assert api_client.get(BASE + "audience/").data["active_users"] == len(expected)
    response = api_client.post(BASE, payload(), format="json")
    pk = response.data["id"]
    late = User.objects.create(username="late-broadcast", phone_number="+989120000779", is_active=True)
    assert process_broadcast_batch(pk, batch_size=2) is False
    item = NotificationBroadcast.objects.get(pk=pk)
    assert item.delivered_count == Notification.objects.filter(broadcast=item).count() == 2
    # Retry/duplicate task resumes its committed cursor, including after an interruption.
    item.status = "failed"
    item.save()
    assert api_client.post(BASE + f"{pk}/retry/").status_code == 202
    while not process_broadcast_batch(pk, batch_size=2):
        pass
    assert process_broadcast_batch(pk, batch_size=2) is True
    recipients = set(Notification.objects.filter(broadcast_id=pk).values_list("user_id", flat=True))
    assert recipients == expected
    assert inactive.pk not in recipients and late.pk not in recipients
    item.refresh_from_db()
    assert item.status == "completed" and item.delivered_count == len(expected)
    assert api_client.post(BASE + f"{pk}/retry/").status_code == 409
    api_client.force_authenticate(buyer_user)
    inbox = api_client.get("/api/v1/operations/notifications/")
    assert any(notice["title"] == item.title for notice in inbox.data["results"])
    assert api_client.get(BASE + f"{pk}/").status_code == 403
    notice = Notification.objects.filter(broadcast=item).first()
    with pytest.raises(IntegrityError), transaction.atomic():
        Notification.objects.create(user_id=notice.user_id, broadcast=item, title=item.title)


def test_broker_failure_is_honest_and_retries_same_broadcast(api_client, staff_user, monkeypatch, enqueue):
    api_client.force_authenticate(staff_user)
    def broken(pk):
        raise OSError("offline test broker")
    monkeypatch.setattr("apps.operations.tasks.enqueue_broadcast", broken)
    data = payload()
    result = api_client.post(BASE, data, format="json")
    assert result.status_code == 503
    item = NotificationBroadcast.objects.get()
    assert item.status == "failed" and item.delivered_count == 0
    monkeypatch.setattr("apps.operations.tasks.enqueue_broadcast", lambda pk: enqueue.append(pk))
    assert api_client.post(BASE, data, format="json").status_code == 202
    assert NotificationBroadcast.objects.count() == 1
    assert api_client.get(BASE).data["results"][0]["id"] == item.pk


def test_failed_batch_rolls_back_notifications_and_progress(staff_user, monkeypatch):
    item = NotificationBroadcast.objects.create(request_key=uuid4(), created_by=staff_user, title="rollback", upper_user_id=staff_user.pk)
    original = Notification.objects.bulk_create
    def insert_then_fail(*args, **kwargs):
        original(*args, **kwargs)
        raise RuntimeError("interrupted batch")
    monkeypatch.setattr(Notification.objects, "bulk_create", insert_then_fail)
    with pytest.raises(RuntimeError):
        process_broadcast_batch(item.pk, batch_size=2)
    item.refresh_from_db()
    assert item.last_user_id == item.delivered_count == 0
    assert not Notification.objects.filter(broadcast=item).exists()


def test_broadcast_history_is_paginated(api_client, staff_user):
    NotificationBroadcast.objects.bulk_create([NotificationBroadcast(request_key=uuid4(), title=str(index), created_by=staff_user) for index in range(25)])
    api_client.force_authenticate(staff_user)
    first = api_client.get(BASE).data
    second = api_client.get(BASE + "?page=2").data
    assert len(first["results"]) == 20 and first["next"]
    assert len(second["results"]) == 5 and second["previous"]


def test_existing_unpublished_request_is_recoverable(api_client, staff_user, enqueue):
    data = payload()
    item = NotificationBroadcast.objects.create(request_key=data["request_key"], title=data["title"], created_by=staff_user, upper_user_id=staff_user.pk, audience_count=1)
    api_client.force_authenticate(staff_user)
    response = api_client.post(BASE, data, format="json")
    assert response.status_code == 202
    assert response.data["id"] == item.pk
    assert enqueue == [item.pk]
    assert NotificationBroadcast.objects.count() == 1
