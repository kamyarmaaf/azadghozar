import logging

from celery import shared_task
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import URLValidator

from apps.accounts.services.smsir import SmsIrError, send_template_sms
from apps.content.models import SupportMessage, SupportReplySms


logger = logging.getLogger(__name__)
validate_https_url = URLValidator(schemes=["https"])


def support_reply_sms_enabled():
    template_id = settings.SMSIR_SUPPORT_REPLY_TEMPLATE_ID
    site_url = settings.SMSIR_SUPPORT_REPLY_SITE_URL
    if not settings.SMSIR_API_KEY.strip() or not template_id.isascii() or not template_id.isdecimal():
        return False
    if int(template_id) <= 0 or str(int(template_id)) == str(settings.SMSIR_TEMPLATE_ID).strip().lstrip("0"):
        return False
    try:
        validate_https_url(site_url)
    except ValidationError:
        return False
    return len(site_url) <= 25


def support_reply_recipient(message):
    conversation = message.conversation
    if conversation.contact_phone:
        return conversation.contact_phone
    user = conversation.user
    return user.phone_number if user and user.is_phone_verified else ""


@shared_task
def send_support_reply_sms(message_id, database="default"):
    statuses = SupportReplySms.Status
    delivery = SupportReplySms.objects.using(database).filter(message_id=message_id)
    if not delivery.filter(status=statuses.PENDING).update(status=statuses.SENDING):
        return

    attempt = delivery.select_related("message").first()
    if attempt is None:
        return
    if attempt.message.sender != SupportMessage.Sender.SUPPORT or not support_reply_sms_enabled():
        delivery.update(status=statuses.SKIPPED)
        return
    try:
        send_template_sms(
            phone_number=attempt.phone_number,
            template_id=settings.SMSIR_SUPPORT_REPLY_TEMPLATE_ID,
            parameters={"SITE": settings.SMSIR_SUPPORT_REPLY_SITE_URL},
        )
    except SmsIrError:
        # The provider may have accepted a request before a timeout. Do not resend it automatically.
        delivery.update(status=statuses.FAILED)
        logger.warning("Support reply SMS could not be confirmed for message %s", message_id)
    else:
        delivery.update(status=statuses.SENT)
