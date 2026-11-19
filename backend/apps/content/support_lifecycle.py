from django.db import IntegrityError, transaction
from rest_framework.exceptions import ValidationError

from .models import SupportConversation
from .serializers import SupportMessageSerializer


def create_conversation(identity):
    # The partial unique constraints also serialize simultaneous guest requests.
    try:
        with transaction.atomic():
            return SupportConversation.objects.create(**identity)
    except IntegrityError:
        return SupportConversation.objects.exclude(status='closed').get(**identity)


def chat_state(conversation):
    return {
        'conversation_id': str(conversation.public_id) if conversation else None,
        'status': conversation.status if conversation else 'open',
        'waiting_for_support': bool(conversation and conversation.status in ('waiting', 'active')),
        'closed_at': conversation.closed_at if conversation else None,
        'closing_note': conversation.closing_note if conversation else '',
    }


def message_page(conversation, params):
    messages = conversation.messages.all() if conversation else None
    cursors = {}
    for key in ('after_id', 'before_id'):
        if key in params:
            try:
                cursor = int(params[key])
                if not 0 <= cursor <= 2**63 - 1:
                    raise ValueError
                cursors[key] = cursor
            except (ValueError, TypeError) as exc:
                raise ValidationError({key: 'شناسه پیام معتبر نیست.'}) from exc
    if len(cursors) > 1:
        raise ValidationError('فقط یک جهت صفحه‌بندی انتخاب کنید.')
    if messages is None:
        return {'messages': [], 'has_older': False, 'has_more': False}
    if 'after_id' in cursors:
        rows = list(messages.filter(id__gt=cursors['after_id']).order_by('id')[:51])
        return {'messages': SupportMessageSerializer(rows[:50], many=True).data, 'has_more': len(rows) > 50, 'has_older': False}
    if 'before_id' in cursors:
        messages = messages.filter(id__lt=cursors['before_id'])
    rows = list(messages.order_by('-id')[:51])
    return {'messages': SupportMessageSerializer(list(reversed(rows[:50])), many=True).data, 'has_older': len(rows) > 50, 'has_more': False}


def close_conversation(conversation, user, note=''):
    from django.utils import timezone
    if conversation.status != 'closed':
        conversation.status = 'closed'
        conversation.closed_at = timezone.now()
        conversation.closed_by = user if user.is_authenticated else None
        conversation.closing_note = note
        conversation.save(update_fields=('status', 'closed_at', 'closed_by', 'closing_note', 'updated_at'))
