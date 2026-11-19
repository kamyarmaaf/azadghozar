from uuid import uuid4
from unittest.mock import patch

import pytest

from apps.content.models import SupportConversation, SupportMessage

BASE = '/api/v1/content/'


@pytest.fixture(autouse=True)
def no_external_services(monkeypatch, settings):
    monkeypatch.delenv('AI_SUPPORT_API_KEY', raising=False)
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)
    settings.SMSIR_SUPPORT_REPLY_TEMPLATE_ID = ''


@pytest.mark.django_db
def test_closed_chat_stays_closed_and_explicit_start_preserves_archive(api_client, buyer_user):
    api_client.force_authenticate(user=buyer_user)
    first = api_client.post(BASE + 'chat/', {'text': 'سلام'}, format='json')
    identity = first.data['conversation_id']
    close = api_client.post(BASE + 'chat/close/', {'conversation_id': identity}, format='json')
    assert close.status_code == 200
    assert close.data['status'] == 'closed'
    assert close.data['closed_at']
    assert api_client.post(BASE + 'chat/', {'text': 'نباید باز شود'}, format='json').status_code == 409
    assert api_client.post(BASE + 'chat/support/', {'name': 'کاربر نمونه', 'phone': '09121111111', 'text': 'کمک'}, format='json').status_code == 409
    same = api_client.post(BASE + 'chat/close/', {'conversation_id': identity}, format='json')
    assert same.data['closed_at'] == close.data['closed_at']
    fresh = api_client.post(BASE + 'chat/start/', {}, format='json')
    assert fresh.status_code == 200
    assert fresh.data['conversation_id'] != identity
    assert fresh.data['messages'] == []
    assert SupportConversation.objects.filter(user=buyer_user).count() == 2
    archived = SupportConversation.objects.get(public_id=identity)
    assert archived.messages.count() == 2
    # A late request from the old tab cannot close or write into the fresh chat.
    assert api_client.post(BASE + 'chat/', {'conversation_id': identity, 'text': 'قدیمی'}, format='json').status_code == 409
    api_client.post(BASE + 'chat/close/', {'conversation_id': identity}, format='json')
    assert SupportConversation.objects.get(public_id=fresh.data['conversation_id']).status == 'open'
    repeated = api_client.post(BASE + 'chat/start/', {}, format='json')
    assert repeated.data['conversation_id'] == fresh.data['conversation_id']


@pytest.mark.django_db
def test_human_queue_suppresses_ai_and_admin_can_reply_and_close(api_client, buyer_user, staff_user):
    api_client.force_authenticate(user=buyer_user)
    handoff = api_client.post(BASE + 'chat/support/', {'name': 'کاربر نمونه', 'phone': '09121111111', 'text': 'درخواست کمک'}, format='json')
    identity = handoff.data['conversation_id']
    with patch('apps.content.views.generate_support_reply') as ai:
        sent = api_client.post(BASE + 'chat/', {'conversation_id': identity, 'text': 'توضیح بیشتر'}, format='json')
    assert sent.status_code == 201
    assert sent.data['reply'] is None
    ai.assert_not_called()
    admin_path = BASE + f'admin/support/{identity}/'
    assert api_client.get(BASE + 'admin/support/').status_code == 403
    assert api_client.post(admin_path + 'close/', {}, format='json').status_code == 403
    api_client.force_authenticate(user=staff_user)
    inbox = api_client.get(BASE + 'admin/support/?status=waiting')
    assert inbox.status_code == 200 and inbox.data['count'] == 1
    assert 'messages' not in inbox.data['results'][0]
    answered = api_client.post(admin_path + 'reply/', {'text': 'در حال بررسی هستیم'}, format='json')
    assert answered.status_code == 201 and answered.data['status'] == 'active'
    assert SupportMessage.objects.filter(sender='support').count() == 1
    closed = api_client.post(admin_path + 'close/', {'closing_note': 'مشکل برطرف شد'}, format='json')
    assert closed.status_code == 200 and closed.data['status'] == 'closed'
    assert api_client.post(admin_path + 'reply/', {'text': 'نباید ارسال شود'}, format='json').status_code == 409
    assert api_client.get(BASE + 'admin/support/?status=closed').data['count'] == 1
    api_client.force_authenticate(user=buyer_user)
    history = api_client.get(BASE + 'chat/')
    assert history.data['closing_note'] == 'مشکل برطرف شد'
    assert history.data['waiting_for_support'] is False
    assert history.data['messages'][-1]['sender'] == 'support'


@pytest.mark.django_db
def test_guest_identity_and_user_ownership_are_enforced(api_client, buyer_user):
    guest = str(uuid4())
    sent = api_client.post(BASE + 'chat/', {'session_id': guest, 'text': 'سلام'}, format='json')
    identity = sent.data['conversation_id']
    payload = {'session_id': str(uuid4()), 'conversation_id': identity}
    assert api_client.get(BASE + 'chat/', payload).status_code == 404
    assert api_client.post(BASE + 'chat/close/', payload, format='json').status_code == 404
    assert api_client.get(BASE + 'admin/support/').status_code in (401, 403)
    api_client.force_authenticate(user=buyer_user)
    assert api_client.get(BASE + 'chat/', {'conversation_id': identity}).status_code == 404
    api_client.force_authenticate(user=None)
    assert api_client.post(BASE + 'chat/close/', {'session_id': guest, 'conversation_id': identity}, format='json').status_code == 200


@pytest.mark.django_db
def test_history_and_inbox_responses_remain_bounded(api_client, buyer_user, staff_user):
    conversation = SupportConversation.objects.create(user=buyer_user)
    SupportMessage.objects.bulk_create([SupportMessage(conversation=conversation, sender='user', text=f'پیام {i}') for i in range(120)])
    api_client.force_authenticate(user=buyer_user)
    newest = api_client.get(BASE + 'chat/')
    assert len(newest.data['messages']) == 50 and newest.data['has_older']
    older = api_client.get(BASE + 'chat/', {'before_id': newest.data['messages'][0]['id']})
    assert len(older.data['messages']) == 50 and older.data['has_older']
    assert older.data['messages'][-1]['id'] < newest.data['messages'][0]['id']
    assert api_client.get(BASE + 'chat/', {'before_id': '-1'}).status_code == 400
    api_client.force_authenticate(user=staff_user)
    detail = api_client.get(BASE + f'admin/support/{conversation.public_id}/')
    assert len(detail.data['messages']) == 50
    for _ in range(22):
        SupportConversation.objects.create(guest_id=uuid4())
    inbox = api_client.get(BASE + 'admin/support/')
    assert inbox.data['count'] == 23 and len(inbox.data['results']) == 20
    assert inbox.data['next']
