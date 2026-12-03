"""Verified privacy requests and a separate administrative review workflow.

Approving a deletion request is deliberately not a database deletion. It never
purges the user's financial, auction or other-party records behind their back.
"""
from datetime import timedelta

from django.db import transaction
from django.core.handlers.asgi import ASGIRequest
from django.db.models import Q
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from .models import OtpChallenge, PrivacyRequest, PrivacyRequestEvent, User
from .phone_change import PrivatePhoneView
from .privacy_export import export_queries, json_chunks, async_json_chunks
from .services.otp import PRIVACY_REQUEST_PURPOSE, request_otp, verify_otp


def locked_user(request):
    from .sessions import require_live_session
    # Do not block FK key-share locks when a review notifies a cancelling user.
    user = User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
    return user, require_live_session(request.auth, user, lock=True)


class Conflict(APIException):
    status_code = 409
    default_detail = 'وضعیت درخواست تغییر کرده است؛ فهرست را به‌روزرسانی کنید.'


class Page(PageNumberPagination):
    page_size = 10


class StartInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=PrivacyRequest.Kind.choices)
    client_request_id = serializers.UUIDField()
    reason = serializers.CharField(max_length=1000, allow_blank=True, default='')
    confirmed = serializers.BooleanField()


def effective_status(item):
    if item.status in ('verifying', 'ready') and item.expires_at <= timezone.now(): return 'expired'
    return item.status


def otp_binding(item):
    return {'privacy_request_id': str(item.pk), 'user_id': item.user_id, 'session_id': str(item.session_id), 'kind': item.kind}


def serialize(item, *, detail=False, admin=False):
    status = effective_status(item)
    data = {'id': str(item.pk), 'tracking_code': 'PR-' + str(item.pk), 'kind': item.kind, 'status': status, 'status_label': PrivacyRequest.Status(status).label, 'reason': item.reason, 'reply': item.reply, 'created_at': item.created_at, 'updated_at': item.updated_at, 'verified_at': item.verified_at, 'downloaded_at': item.downloaded_at, 'expires_at': item.expires_at if item.status in ('verifying', 'ready') else None, 'resend_at': None, 'otp_expires_at': None}
    if status == 'verifying':
        challenge = OtpChallenge.objects.filter(phone_number=item.phone_number, purpose=PRIVACY_REQUEST_PURPOSE).first()
        if challenge:
            data['resend_at'] = challenge.cooldown_until
            if challenge.consumed_at is None and challenge.expires_at > timezone.now() and challenge.metadata == otp_binding(item):
                data['otp_expires_at'] = min(challenge.expires_at, item.expires_at)
    if detail:
        data['events'] = list(item.events.values('status', 'message', 'created_at'))
    if admin:
        data['user'] = {'id': item.user_id, 'name': item.user.display_name if item.user else 'حساب حذف‌شده', 'phone': item.user.phone_number if item.user else '', 'active': bool(item.user and item.user.is_active)}
    return data


def owned(request, pk, *, lock=False, proof=False):
    if lock:
        user, session = locked_user(request)
    else:
        from .sessions import require_live_session
        user = request.user
        session = require_live_session(request.auth, user)
    queryset = PrivacyRequest.objects.select_for_update() if lock else PrivacyRequest.objects.all()
    item = get_object_or_404(queryset, pk=pk, user=user)
    if proof and (item.session_id != session.pk or item.phone_number != user.phone_number or not user.is_phone_verified):
        raise Conflict('این تأیید به نشست و شمارهٔ زمان ثبت درخواست وابسته است؛ درخواست جدیدی ثبت کنید.')
    return user, item


def event(item, status, message=''):
    item.status = status
    item.save()
    PrivacyRequestEvent.objects.create(request=item, status=status, message=message)


class Requests(PrivatePhoneView):
    def get(self, request):
        page = Page()
        rows = page.paginate_queryset(PrivacyRequest.objects.filter(user=request.user), request)
        return page.get_paginated_response([serialize(item) for item in rows])

    @transaction.atomic
    def post(self, request):
        form = StartInput(data=request.data); form.is_valid(raise_exception=True)
        data = form.validated_data
        if not data['confirmed']: raise ValidationError('برای ادامه، توضیحات درخواست را تأیید کنید.')
        user, session = locked_user(request)
        if not user.phone_number or not user.is_phone_verified:
            raise ValidationError('ابتدا شماره موبایل خود را از تنظیمات ثبت و تأیید کنید.')
        previous = PrivacyRequest.objects.filter(user=user, client_request_id=data['client_request_id']).first()
        if previous:
            if previous.kind != data['kind'] or previous.reason != data['reason'] or previous.session_id != session.pk:
                raise Conflict('شناسهٔ درخواست برای اطلاعات یا نشست دیگری استفاده شده است.')
            return Response(serialize(previous, detail=True))
        now = timezone.now()
        PrivacyRequest.objects.filter(user=user, status='verifying', expires_at__lte=now).update(status='expired', updated_at=now)
        if PrivacyRequest.objects.filter(user=user, created_at__gte=now - timedelta(hours=1)).count() >= 5:
            raise ValidationError('حداکثر پنج درخواست در ساعت مجاز است؛ بعداً تلاش کنید.')
        if data['kind'] == 'deletion' and PrivacyRequest.objects.filter(user=user, kind='deletion', status__in=['verifying', 'pending', 'reviewing', 'approved']).exists():
            raise Conflict('درخواست حذف باز دارید؛ همان درخواست را پیگیری یا لغو کنید.')
        item = PrivacyRequest.objects.create(user=user, session=session, phone_number=user.phone_number, client_request_id=data['client_request_id'], kind=data['kind'], reason=data['reason'], expires_at=now + timedelta(minutes=10))
        PrivacyRequestEvent.objects.create(request=item, status='verifying', message='در انتظار تأیید مالک حساب')
        return Response(serialize(item, detail=True), status=201)


class Detail(PrivatePhoneView):
    def get(self, request, pk):
        _, item = owned(request, pk)
        return Response(serialize(item, detail=True))

    @transaction.atomic
    def delete(self, request, pk):
        _, item = owned(request, pk, lock=True)
        if item.status == 'cancelled': return Response(serialize(item, detail=True))
        if item.status not in ('verifying', 'pending', 'reviewing', 'approved', 'ready'): raise Conflict()
        event(item, 'cancelled', 'درخواست توسط صاحب حساب لغو شد.')
        return Response(serialize(item, detail=True))


class SendCode(PrivatePhoneView):
    def post(self, request, pk):
        with transaction.atomic():
            _, item = owned(request, pk, lock=True, proof=True)
            if effective_status(item) != 'verifying': raise Conflict()
        request_otp(phone_number=item.phone_number, purpose=PRIVACY_REQUEST_PURPOSE, metadata=otp_binding(item))
        item.refresh_from_db()
        return Response(serialize(item, detail=True), status=202)


class VerifyCode(PrivatePhoneView):
    def post(self, request, pk):
        from .services.otp import DIGIT_TRANSLATION_TABLE
        code = str(request.data.get('otp', '')).translate(DIGIT_TRANSLATION_TABLE).strip()
        if len(code) != 6 or not code.isascii() or not code.isdecimal(): raise ValidationError('کد تأیید باید ۶ رقم باشد.')
        error = None
        with transaction.atomic():
            _, item = owned(request, pk, lock=True, proof=True)
            if item.verified_at and item.status in ('pending', 'ready'): return Response(serialize(item, detail=True))
            if effective_status(item) != 'verifying': raise Conflict()
            try: verify_otp(phone_number=item.phone_number, purpose=PRIVACY_REQUEST_PURPOSE, code=code, expected_metadata=otp_binding(item))
            except ValidationError as failure: error = failure  # Commit failed-attempt counters.
            else:
                item.verified_at = timezone.now()
                if item.kind == 'export': item.expires_at = timezone.now() + timedelta(minutes=15)
                event(item, 'ready' if item.kind == 'export' else 'pending', 'مالک حساب با کد پیامکی تأیید کرد.')
        if error: raise error
        return Response(serialize(item, detail=True))


class Download(PrivatePhoneView):
    def get(self, request, pk):
        with transaction.atomic():
            user, item = owned(request, pk, lock=True, proof=True)
            if item.kind != 'export' or effective_status(item) != 'ready' or not item.verified_at: raise Conflict('خروجی آماده نیست یا اعتبار آن تمام شده است؛ درخواست جدید ثبت کنید.')
            queries = export_queries(user.pk)
            now = timezone.now()
            item.downloaded_at = now
            item.save(update_fields=['downloaded_at', 'updated_at'])
        stream = async_json_chunks if isinstance(request._request, ASGIRequest) else json_chunks
        response = StreamingHttpResponse(stream(user, str(item.pk), now, queries), content_type='application/json; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="azadgozar-personal-{item.pk}.json"'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Referrer-Policy'] = 'no-referrer'
        return response


class AdminRequests(PrivatePhoneView):
    permission_classes = (IsAdminUser,)

    def get(self, request):
        query = PrivacyRequest.objects.filter(kind='deletion', verified_at__isnull=False).select_related('user')
        status = request.query_params.get('status', '')
        if status:
            if status not in ('pending', 'reviewing', 'approved', 'rejected', 'cancelled'): raise ValidationError('فیلتر وضعیت نامعتبر است.')
            query = query.filter(status=status)
        q = request.query_params.get('q', '').strip()
        if len(q) > 120: raise ValidationError('عبارت جست‌وجو بیش از حد طولانی است.')
        if q: query = query.filter(Q(user__first_name__icontains=q) | Q(user__last_name__icontains=q) | Q(user__phone_number__icontains=q) | Q(user__username__icontains=q) | Q(reason__icontains=q) | Q(id__icontains=q.removeprefix('PR-')))
        page = Page(); rows = page.paginate_queryset(query, request)
        return page.get_paginated_response([serialize(item, admin=True) for item in rows])


class AdminDetail(PrivatePhoneView):
    permission_classes = (IsAdminUser,)

    def get(self, request, pk):
        item = get_object_or_404(PrivacyRequest.objects.select_related('user'), pk=pk, kind='deletion', verified_at__isnull=False)
        from apps.operations.models import AuctionDeposit, Wallet, WalletTopUp
        from apps.service_requests.models import ServiceRequest
        from apps.businesses.models import BusinessProfile
        data = serialize(item, detail=True, admin=True)
        data['review_checks'] = ({'wallet': list(Wallet.objects.filter(user_id=item.user_id).values('initial_credit', 'sandbox_credit')), 'held_deposits': AuctionDeposit.objects.filter(wallet__user_id=item.user_id).count(), 'pending_topups': WalletTopUp.objects.filter(wallet__user_id=item.user_id, status='pending').count(), 'open_services': ServiceRequest.objects.filter(Q(requester_id=item.user_id) | Q(assigned_expert_id=item.user_id)).exclude(status__in=['completed', 'cancelled']).count(), 'business_owner': BusinessProfile.objects.filter(owner_id=item.user_id).exists()} if item.user_id else None)
        return Response(data)

    @transaction.atomic
    def patch(self, request, pk):
        class ReviewInput(serializers.Serializer):
            status = serializers.ChoiceField(choices=['reviewing', 'approved', 'rejected'])
            reply = serializers.CharField(max_length=2000, allow_blank=False)
            expected_updated_at = serializers.DateTimeField()
        form = ReviewInput(data=request.data); form.is_valid(raise_exception=True)
        _, _session = locked_user(request)
        item = get_object_or_404(PrivacyRequest.objects.select_for_update(), pk=pk, kind='deletion', verified_at__isnull=False)
        if not item.user_id: raise Conflict('این حساب قبلاً حذف شده است.')
        if item.updated_at != form.validated_data['expected_updated_at']: raise Conflict()
        if item.user_id == request.user.pk: raise ValidationError('درخواست خودتان باید توسط مدیر دیگری بررسی شود.')
        if item.status not in ('pending', 'reviewing'): raise Conflict()
        next_status = form.validated_data['status']
        if item.status == next_status: raise Conflict()
        item.reply = form.validated_data['reply']; item.reviewed_by = request.user
        event(item, next_status, item.reply)
        from apps.operations.models import Notification, AdminAuditEvent
        Notification.objects.create(user_id=item.user_id, title='به‌روزرسانی درخواست حذف حساب', body=f'کد پیگیری: PR-{item.pk}\n{item.get_status_display()}\n{item.reply}\nپیگیری در پروفایل و تنظیمات ← حریم خصوصی و اطلاعات حساب. تأیید درخواست به معنی اجرای حذف نیست.')
        AdminAuditEvent.objects.create(actor=request.user, actor_label=request.user.display_name[:120], area='users', action='update', target_type='accounts.PrivacyRequest', target_id=str(item.pk), source='api', method='PATCH', http_status=200)
        return Response(serialize(item, detail=True, admin=True))
