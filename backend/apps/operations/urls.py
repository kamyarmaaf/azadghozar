from django.urls import path, include
from rest_framework.routers import SimpleRouter
from . import views

router = SimpleRouter()
router.register("notification-broadcasts", views.NotificationBroadcastViewSet, basename="operations-broadcasts")
router.register("permits", views.PermitViewSet, basename="operations-permits")
for name, view in (("articles", views.ArticleViewSet), ("videos", views.VideoViewSet), ("faqs", views.FAQViewSet), ("banners", views.BannerViewSet), ("notifications", views.NotificationsViewSet), ("history", views.HistoryViewSet), ("cases", views.CaseViewSet), ("organization", views.OrganizationViewSet)):
    router.register(name, view, basename=f"operations-{name}")

urlpatterns = [
    path("public/", views.public_configuration),
    path("settings/", views.site_settings),
    path("newsletter/", views.newsletter),
    path("newsletter/unsubscribe/<uuid:token>/", views.unsubscribe),
    path("analytics/", views.analytics),
    path("contact/<int:pk>/", views.contact_event),
    path("", include(router.urls)),
]
