from django.urls import path, include
from rest_framework.routers import SimpleRouter
from . import views
from .newsletter_views import NewsletterCampaignViewSet
from .article_images import ArticleImageViewSet
from .listing_alerts import ListingAlertViewSet
from .wallet import finish_topup, gateway_settings, start_topup, wallet_detail
from .reports import admin_reports, admin_audit
from .jobs_monitor import jobs_monitor
from .organization_reports import organization_report_rows, organization_report_summary, organization_report_export

router = SimpleRouter()
router.register('article-images', ArticleImageViewSet, basename='article-images')
router.register('listing-alerts', ListingAlertViewSet, basename='listing-alerts')
router.register("newsletter-campaigns", NewsletterCampaignViewSet, basename="newsletter-campaigns")
router.register("notification-broadcasts", views.NotificationBroadcastViewSet, basename="operations-broadcasts")
router.register("permits", views.PermitViewSet, basename="operations-permits")
for name, view in (("articles", views.ArticleViewSet), ("videos", views.VideoViewSet), ("faqs", views.FAQViewSet), ("banners", views.BannerViewSet), ("notifications", views.NotificationsViewSet), ("history", views.HistoryViewSet), ("cases", views.CaseViewSet), ("organization", views.OrganizationViewSet)):
    router.register(name, view, basename=f"operations-{name}")

urlpatterns = [
    path('jobs/monitor/', jobs_monitor, name='jobs-monitor'),
    path('reports/organization/summary/', organization_report_summary),
    path('reports/organization/rows/', organization_report_rows),
    path('reports/organization/export/', organization_report_export),
    path('reports/summary/', admin_reports),
    path('reports/audit/', admin_audit),
    path("wallet/", wallet_detail),
    path("wallet/topups/", start_topup),
    path("wallet/topups/<uuid:pk>/finish/", finish_topup),
    path("wallet/gateways/", gateway_settings),
    path("public/", views.public_configuration),
    path("settings/", views.site_settings),
    path("newsletter/", views.newsletter),
    path("newsletter/unsubscribe/<uuid:token>/", views.unsubscribe),
    path("analytics/", views.analytics),
    path("contact/<int:pk>/", views.contact_event),
    path("", include(router.urls)),
]
