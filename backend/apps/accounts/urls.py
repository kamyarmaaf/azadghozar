from django.urls import path
from apps.accounts.admin_users import AdminUserDetailView, AdminUserListView
from apps.accounts.admin_user_access import AdminUserAccessView
from apps.accounts.dashboard import DashboardSummaryView
from apps.accounts.admin_search import admin_search
from apps.accounts import point_rewards
from apps.accounts import privacy
from apps.accounts.phone_change import StartPhoneChange, PhoneChangeDetail, SendPhoneChangeCode, VerifyPhoneChangeCode
from apps.accounts.session_views import LogoutView, SessionTokenRefreshView

from apps.accounts.views import (
    LoginRequestOTPView,
    LoginVerifyOTPView,
    MeView,
    PasswordLoginView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    ReferralClaimView,
    ReferralStatsView,
    ReferralPointsView,
    ReferralVerifyView,
    RoleChangeApproveView,
    RoleChangePendingView,
    RoleChangeRejectView,
    RoleChangeRequestView,
    RoleChoicesView,
    SignupRequestOTPView,
    SignupCompleteView,
    SignupVerifyOTPView,
)


app_name = "accounts"


urlpatterns = [
    path('privacy/requests/', privacy.Requests.as_view()),
    path('privacy/requests/<uuid:pk>/', privacy.Detail.as_view()),
    path('privacy/requests/<uuid:pk>/send-otp/', privacy.SendCode.as_view()),
    path('privacy/requests/<uuid:pk>/verify-otp/', privacy.VerifyCode.as_view()),
    path('privacy/requests/<uuid:pk>/download/', privacy.Download.as_view()),
    path('admin/privacy/requests/', privacy.AdminRequests.as_view()),
    path('admin/privacy/requests/<uuid:pk>/', privacy.AdminDetail.as_view()),
    path('phone-change/', StartPhoneChange.as_view(), name='phone-change-start'),
    path('phone-change/<uuid:pk>/', PhoneChangeDetail.as_view(), name='phone-change-detail'),
    path('phone-change/<uuid:pk>/send-otp/', SendPhoneChangeCode.as_view(), name='phone-change-send'),
    path('phone-change/<uuid:pk>/verify-otp/', VerifyPhoneChangeCode.as_view(), name='phone-change-verify'),
    path('referrals/rewards/', point_rewards.rewards, name='point-rewards'),
    path('referrals/rewards/redeem/', point_rewards.redeem, name='point-redeem'),
    path('referrals/rewards/history/', point_rewards.redemptions, name='point-redemptions'),
    path('referrals/rewards/targets/', point_rewards.targets, name='point-boost-targets'),
    path('admin/search/', admin_search, name='admin-search'),
    path("dashboard/summary/", DashboardSummaryView.as_view(), name="dashboard-summary"),
    path("admin/users/", AdminUserListView.as_view(), name="admin-users"),
    path("admin/users/<int:pk>/", AdminUserDetailView.as_view(), name="admin-user-detail"),
    path("admin/users/<int:pk>/access/", AdminUserAccessView.as_view(), name="admin-user-access"),
    path(
        "roles/",
        RoleChoicesView.as_view(),
        name="role-choices",
    ),
    path(
        "signup/request-otp/",
        SignupRequestOTPView.as_view(),
        name="signup-request-otp",
    ),
    path(
        "signup/verify-otp/",
        SignupVerifyOTPView.as_view(),
        name="signup-verify-otp",
    ),
    path(
        "signup/complete/",
        SignupCompleteView.as_view(),
        name="signup-complete",
    ),
    path(
        "login/request-otp/",
        LoginRequestOTPView.as_view(),
        name="login-request-otp",
    ),
    path(
        "login/verify-otp/",
        LoginVerifyOTPView.as_view(),
        name="login-verify-otp",
    ),
    path(
        "login/password/",
        PasswordLoginView.as_view(),
        name="password-login",
    ),
    path(
        "password-reset/request-otp/",
        PasswordResetRequestView.as_view(),
        name="password-reset-request",
    ),
    path(
        "password-reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="password-reset-confirm",
    ),
    path(
        "token/refresh/",
        SessionTokenRefreshView.as_view(),
        name="token-refresh",
    ),
    path('logout/', LogoutView.as_view(), name='logout'),
    path(
        "me/",
        MeView.as_view(),
        name="me",
    ),
    path(
        "referrals/verify/",
        ReferralVerifyView.as_view(),
        name="referral-verify",
    ),
    path("referrals/points/", ReferralPointsView.as_view(), name="referral-points"),
    path(
        "referrals/stats/",
        ReferralStatsView.as_view(),
        name="referral-stats",
    ),
    path(
        "referrals/<int:pk>/claim/",
        ReferralClaimView.as_view(),
        name="referral-claim",
    ),
    path(
        "role-changes/",
        RoleChangeRequestView.as_view(),
        name="role-change-list-create",
    ),
    path(
        "role-changes/pending/",
        RoleChangePendingView.as_view(),
        name="role-change-pending",
    ),
    path(
        "role-changes/<int:pk>/approve/",
        RoleChangeApproveView.as_view(),
        name="role-change-approve",
    ),
    path(
        "role-changes/<int:pk>/reject/",
        RoleChangeRejectView.as_view(),
        name="role-change-reject",
    ),
]
