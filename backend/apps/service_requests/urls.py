from django.urls import path

from apps.service_requests.views import (
    AdminExpertListView,
    AdminServiceRequestDetailView,
    AdminServiceRequestListView,
    ExpertServiceRequestDetailView,
    ExpertServiceRequestListView,
    ListingVisitAvailabilityView,
    ListingVisitRequestCreateView,
    ManagedListingVisitRequestDetailView,
    ManagedListingVisitRequestListView,
    MyListingVisitRequestCancelView,
    MyListingVisitRequestListView,
    MyServiceRequestListView,
    ServiceRequestCreateView,
    ServiceRequestTrackingView,
)


app_name = "service_requests"
from .expert_tools import ExpertSummaryView, ReportAttachmentDownloadView
from .guest_reports import GuestReportOtpView, GuestReportVerifyView, GuestReportView, GuestReportTextView, GuestReportAttachmentView

urlpatterns = [
    path('guest-report/request-otp/', GuestReportOtpView.as_view(), name='guest-report-otp'),
    path('guest-report/verify/', GuestReportVerifyView.as_view(), name='guest-report-verify'),
    path('guest-report/<uuid:request_id>/', GuestReportView.as_view(), name='guest-report'),
    path('guest-report/<uuid:request_id>/download/', GuestReportTextView.as_view(), name='guest-report-text'),
    path('guest-report/<uuid:request_id>/attachments/<uuid:attachment_id>/', GuestReportAttachmentView.as_view(), name='guest-report-attachment'),
    path('expert/summary/', ExpertSummaryView.as_view(), name='expert-summary'),
    path('<uuid:request_id>/report-attachments/<uuid:attachment_id>/', ReportAttachmentDownloadView.as_view(), name='report-download'),
    path("", ServiceRequestCreateView.as_view(), name="create"),
    path("track/", ServiceRequestTrackingView.as_view(), name="track"),
    path("mine/", MyServiceRequestListView.as_view(), name="mine"),
    path("admin/", AdminServiceRequestListView.as_view(), name="admin-list"),
    path("admin/experts/", AdminExpertListView.as_view(), name="admin-experts"),
    path(
        "admin/<uuid:request_id>/",
        AdminServiceRequestDetailView.as_view(),
        name="admin-detail",
    ),
    path("expert/", ExpertServiceRequestListView.as_view(), name="expert-list"),
    path(
        "expert/<uuid:request_id>/",
        ExpertServiceRequestDetailView.as_view(),
        name="expert-detail",
    ),
    path(
        "visits/availability/",
        ListingVisitAvailabilityView.as_view(),
        name="visit-availability",
    ),
    path("visits/", ListingVisitRequestCreateView.as_view(), name="visit-create"),
    path("visits/mine/", MyListingVisitRequestListView.as_view(), name="visit-mine"),
    path(
        "visits/mine/<uuid:request_id>/cancel/",
        MyListingVisitRequestCancelView.as_view(),
        name="visit-cancel",
    ),
    path(
        "visits/managed/",
        ManagedListingVisitRequestListView.as_view(),
        name="visit-managed-list",
    ),
    path(
        "visits/managed/<uuid:request_id>/",
        ManagedListingVisitRequestDetailView.as_view(),
        name="visit-managed-detail",
    ),
]
