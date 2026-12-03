from django.urls import path

from apps.businesses.views import (
    AdminBusinessListView,
    AdminBusinessDetailView,
    AdminBusinessReviewView,
    AdminSubscriptionListView,
    AdminSubscriptionReviewView,
    BusinessDashboardView,
    BusinessMemberDetailView,
    BusinessMemberListCreateView,
    BusinessSubscriptionListCreateView,
    MyBusinessListingView,
    MyBusinessView,
    PublicBusinessDetailView,
    PublicBusinessListView,
    PublicBusinessListingView,
)

app_name = "businesses"

from .gallery_plan import gallery_plan, boost

from .agency_plan import pin_listing, agency_insights
from .auctions import business_auctions
from . import reviews
from .admin_plans import admin_plans, admin_plan_detail

urlpatterns = [
    path('admin/plans/', admin_plans, name='admin-plans'),
    path('admin/plans/<int:pk>/', admin_plan_detail, name='admin-plan-detail'),
    path('me/reviews/', reviews.business_reviews),
    path('me/reviews/<int:pk>/reply/', reviews.business_reply),
    path('admin/reviews/', reviews.admin_reviews),
    path('admin/reviews/<int:pk>/', reviews.moderate_review),
    path('<str:slug>/reviews/mine/', reviews.own_review),
    path('<str:slug>/reviews/', reviews.public_reviews),
    path('me/auctions/', business_auctions, name='business-auctions'),
    path('me/listings/<int:pk>/pin/', pin_listing),
    path('me/agency-insights/', agency_insights),
    path('me/gallery-plan/', gallery_plan),
    path('me/listings/<int:pk>/boost/', boost),
    path("", PublicBusinessListView.as_view(), name="business-list"),
    path("me/profile/", MyBusinessView.as_view(), name="my-business"),
    path("me/dashboard/", BusinessDashboardView.as_view(), name="business-dashboard"),
    path("me/listings/", MyBusinessListingView.as_view(), name="my-business-listings"),
    path("me/members/", BusinessMemberListCreateView.as_view(), name="business-members"),
    path(
        "me/members/<int:member_id>/",
        BusinessMemberDetailView.as_view(),
        name="business-member-detail",
    ),
    path(
        "me/subscriptions/",
        BusinessSubscriptionListCreateView.as_view(),
        name="business-subscriptions",
    ),
    path("admin/profiles/<int:pk>/", AdminBusinessDetailView.as_view(), name="admin-business-detail"),
    path("admin/profiles/", AdminBusinessListView.as_view(), name="admin-business-list"),
    path(
        "admin/profiles/<int:pk>/review/",
        AdminBusinessReviewView.as_view(),
        name="admin-business-review",
    ),
    path(
        "admin/subscriptions/",
        AdminSubscriptionListView.as_view(),
        name="admin-subscription-list",
    ),
    path(
        "admin/subscriptions/<int:pk>/review/",
        AdminSubscriptionReviewView.as_view(),
        name="admin-subscription-review",
    ),
    path(
        "<str:slug>/listings/",
        PublicBusinessListingView.as_view(),
        name="business-listings",
    ),
    path("<str:slug>/", PublicBusinessDetailView.as_view(), name="business-detail"),
]
