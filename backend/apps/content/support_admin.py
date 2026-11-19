from django.db import transaction
from django.db.models import OuterRef, Q, Subquery
from django.db.models.functions import Substr
from rest_framework import serializers, viewsets, mixins
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .models import SupportConversation, SupportMessage
from .serializers import SupportMessageSerializer
from .support_lifecycle import chat_state, close_conversation, message_page


class InboxPages(PageNumberPagination):
    page_size = 20


class ConversationSummary(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    phone = serializers.SerializerMethodField()
    last_text = serializers.CharField(read_only=True, allow_null=True)
    last_sender = serializers.CharField(read_only=True, allow_null=True)

    class Meta:
        model = SupportConversation
        fields = ('public_id', 'name', 'phone', 'status', 'created_at', 'updated_at', 'closed_at', 'closing_note', 'last_text', 'last_sender')

    def get_name(self, obj):
        return obj.contact_name or (obj.user.display_name if obj.user_id else 'مهمان')

    def get_phone(self, obj):
        return obj.contact_phone or (obj.user.phone_number if obj.user_id else '')


class AdminSupportViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = (IsAdminUser,)
    serializer_class = ConversationSummary
    pagination_class = InboxPages
    lookup_field = 'public_id'

    def get_queryset(self):
        latest = SupportMessage.objects.filter(conversation_id=OuterRef('pk')).order_by('-id')
        query = SupportConversation.objects.select_related('user').annotate(
            last_text=Substr(Subquery(latest.values('text')[:1]), 1, 160),
            last_sender=Subquery(latest.values('sender')[:1]),
        ).order_by('-updated_at', '-id')
        if self.action == 'list':
            state = self.request.query_params.get('status')
            if state in SupportConversation.Status.values:
                query = query.filter(status=state)
            search = self.request.query_params.get('q', '').strip()[:120]
            if search:
                query = query.filter(Q(contact_name__icontains=search) | Q(contact_phone__icontains=search) | Q(user__phone_number__icontains=search) | Q(user__first_name__icontains=search) | Q(user__last_name__icontains=search))
        return query

    def retrieve(self, request, *args, **kwargs):
        conversation = self.get_object()
        return Response({**self.get_serializer(conversation).data, **chat_state(conversation), **message_page(conversation, request.query_params)})

    @action(detail=True, methods=['post'])
    def reply(self, request, public_id=None):
        serializer = SupportMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target = self.get_object()
        with transaction.atomic():
            conversation = SupportConversation.objects.select_for_update().get(pk=target.pk)
            if conversation.status == 'closed':
                return Response({'detail': 'گفتگو بسته شده و امکان ارسال پاسخ ندارد.'}, status=409)
            # Claim the human conversation. Never send an AI reply in this state.
            conversation.status = SupportConversation.Status.ACTIVE
            conversation.save(update_fields=('status', 'updated_at'))
            message = serializer.save(conversation=conversation, sender=SupportMessage.Sender.SUPPORT)
        return Response({**SupportMessageSerializer(message).data, **chat_state(conversation)}, status=201)

    @action(detail=True, methods=['post'])
    def close(self, request, public_id=None):
        class CloseInput(serializers.Serializer):
            closing_note = serializers.CharField(max_length=1000, required=False, allow_blank=True)
        data = CloseInput(data=request.data)
        data.is_valid(raise_exception=True)
        target = self.get_object()
        with transaction.atomic():
            conversation = SupportConversation.objects.select_for_update().get(pk=target.pk)
            close_conversation(conversation, request.user, data.validated_data.get('closing_note', ''))
        return Response(chat_state(conversation))
