from django.db.models import F, Q
from django.utils import timezone
from uuid import UUID
from rest_framework import generics, mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny
from django.db import transaction
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.content.models import (
    AboutPage,
    Article,
    ContactPage,
    EducationalVideo,
    FrequentlyAskedQuestion,
    SupportConversation,
    SupportMessage,
)
from apps.content.pagination import (
    EducationalVideoPagination,
    FrequentlyAskedQuestionPagination,
    ArticlePagination,
)
from apps.content.serializers import (
    EducationalVideoSerializer,
    EducationalVideoSummarySerializer,
    FrequentlyAskedQuestionSerializer,
    ArticleSerializer,
    ArticleSummarySerializer,
    AboutPageSerializer,
    ContactMessageCreateSerializer,
    ContactPageSerializer,
    SupportHandoffSerializer,
    SupportMessageSerializer,
)
from apps.content.support_ai import ai_support_enabled, generate_support_reply
from apps.content.support_lifecycle import chat_state, close_conversation, create_conversation, message_page


class AboutPageAPIView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        page = (
            AboutPage.objects.filter(site_key="main", is_published=True)
            .prefetch_related("statistics", "team_members", "trust_items")
            .first()
        )
        if page is None:
            raise NotFound("محتوای صفحه درباره ما هنوز منتشر نشده است.")
        return Response(AboutPageSerializer(page, context={"request": request}).data)


class ContactPageAPIView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        page = ContactPage.objects.filter(site_key="main", is_published=True).first()
        if page is None:
            raise NotFound("اطلاعات صفحه تماس با ما هنوز منتشر نشده است.")
        return Response(ContactPageSerializer(page).data)


class ContactMessageCreateAPIView(generics.CreateAPIView):
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "contact_message_create"
    serializer_class = ContactMessageCreateSerializer


class SupportChatAPIView(APIView):
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "support_chat"

    def get_throttles(self):
        if self.request.method == "GET":
            self.throttle_scope = "support_chat_read"
        return super().get_throttles()

    def _guest_id(self, request) -> UUID:
        raw_value = request.query_params.get("session_id") or request.data.get("session_id")
        if not raw_value:
            raise ValidationError({"session_id": "شناسه نشست پشتیبانی ارسال نشده است."})
        try:
            return UUID(str(raw_value))
        except (TypeError, ValueError, AttributeError) as exc:
            raise ValidationError({"session_id": "شناسه نشست پشتیبانی معتبر نیست."}) from exc

    def _conversation(self, request, *, create: bool = False):
        if request.user.is_authenticated:
            query = {"user": request.user}
        else:
            query = {"guest_id": self._guest_id(request)}
        conversations = SupportConversation.objects.filter(**query)
        requested = request.query_params.get('conversation_id') or request.data.get('conversation_id')
        if requested:
            try:
                conversation = conversations.filter(public_id=UUID(str(requested))).first()
            except (ValueError, TypeError, AttributeError) as exc:
                raise ValidationError({'conversation_id': 'شناسه گفتگو معتبر نیست.'}) from exc
            if conversation is None:
                raise NotFound('گفتگو پیدا نشد.')
            return conversation
        conversation = conversations.exclude(status='closed').first() or conversations.first()
        return create_conversation(query) if create and conversation is None else conversation

    def get(self, request):
        conversation = self._conversation(request)
        return Response(
            {
                **chat_state(conversation),
                **message_page(conversation, request.query_params),
                "ai_enabled": ai_support_enabled(),
            }
        )

    def post(self, request):
        serializer = SupportMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            conversation = self._conversation(request, create=True)
            conversation = SupportConversation.objects.select_for_update().get(pk=conversation.pk)
            history = list(conversation.messages.filter(is_handoff=False).order_by("-created_at", "-id")[:10])
            history.reverse()
            if conversation.status == SupportConversation.Status.CLOSED:
                return Response({'detail': 'این گفتگو بسته شده است؛ گفتگوی جدید شروع کنید.'}, status=409)
            conversation.save(update_fields=("status", "updated_at"))
            message = serializer.save(conversation=conversation, sender=SupportMessage.Sender.USER)

        reply = None
        if conversation.status == SupportConversation.Status.OPEN:
            reply_text = generate_support_reply(question=message.text, history=history)
            with transaction.atomic():
                conversation = SupportConversation.objects.select_for_update().get(pk=conversation.pk)
                if conversation.status == SupportConversation.Status.OPEN:
                    reply = SupportMessage.objects.create(conversation=conversation, sender=SupportMessage.Sender.AI, text=reply_text)
        return Response(
            {
                **SupportMessageSerializer(message).data,
                "reply": SupportMessageSerializer(reply).data if reply else None,
                **chat_state(conversation),
                "ai_enabled": ai_support_enabled(),
            },
            status=201,
        )


class SupportHandoffAPIView(SupportChatAPIView):
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = SupportHandoffSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            conversation = self._conversation(request, create=True)
            conversation = SupportConversation.objects.select_for_update().get(pk=conversation.pk)
            if conversation.status == SupportConversation.Status.CLOSED:
                return Response({'detail': 'این گفتگو بسته شده است؛ گفتگوی جدید شروع کنید.'}, status=409)
            if conversation.status in (SupportConversation.Status.WAITING, SupportConversation.Status.ACTIVE):
                return Response({"detail": "درخواست پشتیبانی شما قبلاً ثبت شده است."}, status=409)
            conversation.status = SupportConversation.Status.WAITING
            conversation.contact_name = data["name"]
            conversation.contact_phone = data["phone"]
            conversation.save(update_fields=("status", "contact_name", "contact_phone", "updated_at"))
            message = SupportMessage.objects.create(
                conversation=conversation,
                sender=SupportMessage.Sender.USER,
                text=data["text"],
                is_handoff=True,
            )
        return Response({**SupportMessageSerializer(message).data, **chat_state(conversation)}, status=201)


class SupportCloseAPIView(SupportChatAPIView):
    http_method_names = ['post', 'options']

    def post(self, request):
        if not request.data.get('conversation_id'):
            raise ValidationError({'conversation_id': 'شناسه گفتگو ارسال نشده است.'})
        with transaction.atomic():
            conversation = self._conversation(request)
            conversation = SupportConversation.objects.select_for_update().get(pk=conversation.pk)
            close_conversation(conversation, request.user)
        return Response(chat_state(conversation))


class SupportStartAPIView(SupportChatAPIView):
    http_method_names = ['post', 'options']

    def post(self, request):
        identity = {'user': request.user} if request.user.is_authenticated else {'guest_id': self._guest_id(request)}
        conversation = SupportConversation.objects.filter(**identity).exclude(status='closed').first()
        if conversation is None:
            conversation = create_conversation(identity)
        return Response({**chat_state(conversation), **message_page(conversation, {}), 'ai_enabled': ai_support_enabled()})


class EducationalVideoViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = EducationalVideoSerializer
    permission_classes = (AllowAny,)
    pagination_class = EducationalVideoPagination
    lookup_field = "slug"

    def uses_summary(self):
        return self.action == "list" and self.request.query_params.get("summary") == "1"

    def get_serializer_class(self):
        return EducationalVideoSummarySerializer if self.uses_summary() else EducationalVideoSerializer

    def get_queryset(self):
        queryset = EducationalVideo.objects.filter(
            is_published=True,
            published_at__lte=timezone.now(),
        )
        category = self.request.query_params.get("category", "").strip()
        query = self.request.query_params.get("q", "").strip()
        if category:
            queryset = queryset.filter(category=category)
        if query:
            queryset = queryset.filter(
                Q(title__icontains=query)
                | Q(description__icontains=query)
                | Q(author__icontains=query)
            )
        if self.uses_summary():
            queryset = queryset.defer("content", "description", "video")
        return queryset

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        EducationalVideo.objects.filter(pk=instance.pk).update(
            view_count=F("view_count") + 1,
        )
        instance.refresh_from_db(fields=("view_count",))
        return Response(self.get_serializer(instance).data)

    @action(detail=False, methods=("get",), url_path="categories")
    def categories(self, request):
        return Response(
            [
                {"value": value, "label": label}
                for value, label in EducationalVideo.Category.choices
            ]
        )


class FrequentlyAskedQuestionViewSet(
    mixins.ListModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = FrequentlyAskedQuestionSerializer
    permission_classes = (AllowAny,)
    pagination_class = FrequentlyAskedQuestionPagination

    def get_queryset(self):
        queryset = FrequentlyAskedQuestion.objects.filter(is_published=True)
        category = self.request.query_params.get("category", "").strip()
        query = self.request.query_params.get("q", "").strip()
        if category:
            queryset = queryset.filter(category=category)
        if query:
            queryset = queryset.filter(
                Q(question__icontains=query) | Q(answer__icontains=query)
            )
        return queryset

    @action(detail=False, methods=("get",), url_path="categories")
    def categories(self, request):
        return Response(
            [
                {"value": value, "label": label}
                for value, label in FrequentlyAskedQuestion.Category.choices
            ]
        )


class ArticleViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = ArticleSerializer
    permission_classes = (AllowAny,)
    pagination_class = ArticlePagination
    lookup_field = "slug"

    def uses_summary(self):
        return self.action == "list" and self.request.query_params.get("summary") == "1"

    def get_serializer_class(self):
        return ArticleSummarySerializer if self.uses_summary() else ArticleSerializer

    def get_queryset(self):
        queryset = Article.objects.filter(
            is_published=True,
            published_at__lte=timezone.now(),
        )
        category = self.request.query_params.get("category", "").strip()
        query = self.request.query_params.get("q", "").strip()
        if category:
            queryset = queryset.filter(category=category)
        if query:
            queryset = queryset.filter(
                Q(title__icontains=query)
                | Q(summary__icontains=query)
                | Q(content__icontains=query)
                | Q(author__icontains=query)
            )
        if self.uses_summary():
            queryset = queryset.defer("content", "meta_title", "meta_description")
        return queryset

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        Article.objects.filter(pk=instance.pk).update(
            view_count=F("view_count") + 1,
        )
        instance.refresh_from_db(fields=("view_count",))
        return Response(self.get_serializer(instance).data)

    @action(detail=False, methods=("get",), url_path="categories")
    def categories(self, request):
        return Response(
            [
                {"value": value, "label": label}
                for value, label in Article.Category.choices
            ]
        )
