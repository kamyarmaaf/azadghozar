from django.db import transaction
from django.db.models import Count, Max, Q
from django.utils import timezone
from rest_framework import serializers, mixins
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.viewsets import GenericViewSet
from .models import NewsletterCampaign, NewsletterSubscriber
from .newsletter import readiness, enqueue_newsletter


class CampaignInput(serializers.Serializer):
    request_key = serializers.UUIDField()
    subject = serializers.CharField(max_length=180)
    body = serializers.CharField(max_length=20000)

    def validate_subject(self, value):
        if "\r" in value or "\n" in value:
            raise serializers.ValidationError("عنوان باید در یک خط باشد.")
        return value


class CampaignOutput(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    sent_count = serializers.IntegerField(read_only=True)
    skipped_count = serializers.SerializerMethodField()
    uncertain_count = serializers.IntegerField(read_only=True)
    can_resume = serializers.SerializerMethodField()

    def get_skipped_count(self, item):
        if item.status in {"completed", "review"}:
            return max(item.skipped_record_count, item.audience_count - item.sent_count - item.uncertain_count, 0)
        return item.skipped_record_count

    def get_can_resume(self, item):
        return item.status in {"failed", "queued", "sending"} and (
            not item.lease_until or item.lease_until < timezone.now())

    class Meta:
        model = NewsletterCampaign
        fields = ["id", "subject", "status", "status_label", "audience_count", "sent_count",
                  "skipped_count", "uncertain_count", "last_error", "created_at", "can_resume"]


class CampaignPages(PageNumberPagination):
    page_size = 20


class NewsletterCampaignViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, GenericViewSet):
    permission_classes = [IsAdminUser]
    serializer_class = CampaignOutput
    pagination_class = CampaignPages
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        return NewsletterCampaign.objects.defer("body").annotate(
            sent_count=Count("deliveries", filter=Q(deliveries__status="sent")),
            skipped_record_count=Count("deliveries", filter=Q(deliveries__status="skipped")),
            uncertain_count=Count("deliveries", filter=Q(deliveries__status="uncertain")),
        ).order_by("-id")

    @action(detail=False, methods=["get"])
    def readiness(self, request):
        return Response({**readiness(), "active_subscribers": NewsletterSubscriber.objects.filter(is_active=True).count()})

    def create(self, request):
        data = CampaignInput(data=request.data)
        data.is_valid(raise_exception=True)
        if not readiness()["ready"]:
            return Response({"detail": "تنظیمات SMTP و نشانی عمومی سایت آماده نیست.", **readiness()}, status=503)
        audience = NewsletterSubscriber.objects.filter(is_active=True).aggregate(total=Count("id"), upper=Max("id"))
        item, created = NewsletterCampaign.objects.get_or_create(request_key=data.validated_data["request_key"], defaults={
            "subject": data.validated_data["subject"], "body": data.validated_data["body"], "created_by": request.user,
            "audience_count": audience["total"], "upper_subscriber_id": audience["upper"] or 0,
        })
        if (item.created_by_id != request.user.pk or item.subject != data.validated_data["subject"]
                or item.body != data.validated_data["body"]):
            return Response({"detail": "این شناسه متعلق به ارسال دیگری است."}, status=409)
        return self._enqueue(item.pk)

    def _enqueue(self, pk):
        if not readiness()["ready"]:
            return Response({"detail": "تنظیمات ارسال ایمیل آماده نیست."}, status=503)
        with transaction.atomic():
            item = NewsletterCampaign.objects.select_for_update().get(pk=pk)
            if item.status in {"completed", "review"} or (item.lease_until and item.lease_until > timezone.now()):
                return Response(self.get_serializer(self.get_queryset().get(pk=pk)).data)
            try:
                enqueue_newsletter(pk)
                item.status, item.last_error = "queued", ""
                code = 202
            except Exception:
                item.status, item.last_error = "failed", "اتصال به صف ارسال برقرار نشد؛ دوباره تلاش کنید."
                code = 503
            item.save()
            result = self.get_serializer(self.get_queryset().get(pk=pk)).data
            if code == 503:
                result = {"detail": item.last_error, "campaign": result}
            return Response(result, status=code)

    @action(detail=True, methods=["post"])
    def resume(self, request, pk=None):
        return self._enqueue(self.get_object().pk)
