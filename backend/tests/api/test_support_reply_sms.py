from unittest.mock import patch
from uuid import uuid4

import pytest
from django.db import transaction

from apps.accounts.services.smsir import SmsIrError
from apps.content.models import SupportConversation, SupportMessage, SupportReplySms
from apps.content.tasks import send_support_reply_sms


@pytest.fixture
def sms_settings(settings):
    settings.SMSIR_API_KEY = "test-key"
    settings.SMSIR_TEMPLATE_ID = "123"
    settings.SMSIR_SUPPORT_REPLY_TEMPLATE_ID = "456"
    settings.SMSIR_SUPPORT_REPLY_SITE_URL = "https://example.com"


@pytest.mark.django_db
def test_only_new_staff_reply_is_queued_after_commit(sms_settings, django_capture_on_commit_callbacks):
    conversation = SupportConversation.objects.create(guest_id=uuid4(), contact_phone="+989121234567")
    with patch("apps.content.signals.send_support_reply_sms.delay") as enqueue:
        with django_capture_on_commit_callbacks(execute=True):
            conversation.messages.create(sender=SupportMessage.Sender.USER, text="Question")
            conversation.messages.create(sender=SupportMessage.Sender.AI, text="AI response")
            reply = conversation.messages.create(sender=SupportMessage.Sender.SUPPORT, text="Staff response")
            reply.text = "Edited response"
            reply.save()
            with pytest.raises(RuntimeError), transaction.atomic():
                conversation.messages.create(sender=SupportMessage.Sender.SUPPORT, text="Rolled back")
                raise RuntimeError
            enqueue.assert_not_called()
        enqueue.assert_called_once_with(reply.pk, "default")

    with patch("apps.content.tasks.send_template_sms") as send:
        send_support_reply_sms(reply.pk)
        send_support_reply_sms(reply.pk)
        send.assert_called_once_with(
            phone_number=conversation.contact_phone,
            template_id="456",
            parameters={"SITE": "https://example.com"},
        )
    reply.refresh_from_db()
    assert reply.reply_sms.status == SupportReplySms.Status.SENT


@pytest.mark.django_db
def test_guest_without_number_is_skipped(sms_settings, django_capture_on_commit_callbacks):
    conversation = SupportConversation.objects.create(guest_id=uuid4())
    with django_capture_on_commit_callbacks() as callbacks:
        reply = conversation.messages.create(sender=SupportMessage.Sender.SUPPORT, text="Staff response")
    assert not callbacks
    reply.refresh_from_db()
    assert reply.reply_sms.status == SupportReplySms.Status.SKIPPED


@pytest.mark.django_db
def test_uncertain_delivery_is_visible_and_does_not_resend(sms_settings, buyer_user):
    buyer_user.is_phone_verified = True
    buyer_user.save(update_fields=["is_phone_verified"])
    conversation = SupportConversation.objects.create(user=buyer_user)
    reply = conversation.messages.create(sender=SupportMessage.Sender.SUPPORT, text="Staff response")
    with patch("apps.content.tasks.send_template_sms", side_effect=SmsIrError("Timeout")) as send:
        send_support_reply_sms(reply.pk)
        send_support_reply_sms(reply.pk)
        send.assert_called_once_with(
            phone_number=buyer_user.phone_number,
            template_id="456",
            parameters={"SITE": "https://example.com"},
        )
    reply.refresh_from_db()
    assert reply.reply_sms.status == SupportReplySms.Status.FAILED
