from django.urls import path
from rest_framework.routers import SimpleRouter

from apps.content.views import (
    AboutPageAPIView,
    ArticleViewSet,
    ContactMessageCreateAPIView,
    ContactPageAPIView,
    EducationalVideoViewSet,
    FrequentlyAskedQuestionViewSet,
    SupportChatAPIView,
    SupportHandoffAPIView,
    SupportCloseAPIView,
    SupportStartAPIView,
)
from apps.content.support_admin import AdminSupportViewSet
from apps.content.seo import ContentSeoAPIView
from apps.content.availability import PublicDocumentAvailability


app_name = "content"

router = SimpleRouter()
router.register("videos", EducationalVideoViewSet, basename="educational-video")
router.register("faqs", FrequentlyAskedQuestionViewSet, basename="faq")
router.register("articles", ArticleViewSet, basename="article")
router.register('admin/support', AdminSupportViewSet, basename='admin-support')

urlpatterns = [
    path('seo/', ContentSeoAPIView.as_view(), name='content-seo'),
    path('availability/', PublicDocumentAvailability.as_view(), name='public-document-availability'),
    path("about/", AboutPageAPIView.as_view(), name="about"),
    path("contact/", ContactPageAPIView.as_view(), name="contact"),
    path("contact/messages/", ContactMessageCreateAPIView.as_view(), name="contact-message-create"),
    path("chat/", SupportChatAPIView.as_view(), name="support-chat"),
    path("chat/support/", SupportHandoffAPIView.as_view(), name="support-handoff"),
    path('chat/close/', SupportCloseAPIView.as_view(), name='support-close'),
    path('chat/start/', SupportStartAPIView.as_view(), name='support-start'),
    *router.urls,
]
