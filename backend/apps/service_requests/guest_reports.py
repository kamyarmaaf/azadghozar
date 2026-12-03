"""Short-lived, phone-verified capabilities for completed guest service reports."""
import re

from django.core import signing
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed, NotFound, ValidationError
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.services.otp import (
    DIGIT_TRANSLATION_TABLE, SERVICE_REPORT_PURPOSE, normalize_phone_number,
    request_otp, verify_otp,
)
from .expert_tools import report_attachment_response
from .models import ServiceReportAttachment, ServiceRequest
from .serializers import GuestServiceReportSerializer

REPORT_ACCESS_SECONDS = 600
REPORT_TOKEN_SALT = 'service-requests.guest-report.v1'
ACCESS_ERROR = 'دسترسی گزارش معتبر نیست یا پایان یافته است. شمارهٔ ثبت‌شده را دوباره تأیید کنید.'


class GuestReportIdentity(serializers.Serializer):
    request_id = serializers.UUIDField()
    contact_phone = serializers.CharField(max_length=20)

    def validate_contact_phone(self, value):
        return normalize_phone_number(value)


class GuestReportVerification(GuestReportIdentity):
    otp = serializers.CharField(min_length=6, max_length=6)

    def validate_otp(self, value):
        value = value.translate(DIGIT_TRANSLATION_TABLE)
        if not re.fullmatch(r'[0-9]{6}', value):
            raise ValidationError('کد شش‌رقمی وارد کنید.')
        return value


def eligible_guest_request(request_id, phone=None, *, lock=False):
    queryset = ServiceRequest.objects.filter(
        public_id=request_id, requester__isnull=True, status=ServiceRequest.Status.COMPLETED,
    ).select_related('assigned_expert').prefetch_related('report_attachments')
    if phone is not None:
        queryset = queryset.filter(contact_phone=phone)
    if lock:
        queryset = queryset.select_for_update(of=('self',))
    item = get_object_or_404(queryset)
    if not item.has_final_report:
        raise NotFound('گزارش در دسترس نیست.')
    return item


def phone_digest(item):
    return salted_hmac(REPORT_TOKEN_SALT, item.contact_phone).hexdigest()


def token_for_report(item):
    return signing.dumps({'request_id': str(item.public_id), 'phone': phone_digest(item), 'revision': item.updated_at.isoformat()}, salt=REPORT_TOKEN_SALT)


def authorized_report(request, request_id):
    # Capabilities are headers, never public URLs, cookies, login JWTs or query strings.
    scheme, _, token = request.headers.get('Authorization', '').partition(' ')
    if scheme != 'ServiceReport' or not token or len(token) > 2048:
        raise AuthenticationFailed(ACCESS_ERROR)
    try:
        payload = signing.loads(token, salt=REPORT_TOKEN_SALT, max_age=REPORT_ACCESS_SECONDS)
    except (signing.BadSignature, ValueError, TypeError):
        raise AuthenticationFailed(ACCESS_ERROR) from None
    if not isinstance(payload, dict) or payload.get('request_id') != str(request_id):
        raise NotFound('گزارش در دسترس نیست.')
    item = eligible_guest_request(request_id)
    if not constant_time_compare(str(payload.get('phone', '')), phone_digest(item)) or payload.get('revision') != item.updated_at.isoformat():
        raise AuthenticationFailed(ACCESS_ERROR)
    return item


class GuestReportBase(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)
    parser_classes = (JSONParser,)
    throttle_classes = (ScopedRateThrottle,)

    def get_authenticate_header(self, request):
        return 'ServiceReport realm="service-report"'

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        response['Pragma'] = 'no-cache'
        response['Referrer-Policy'] = 'no-referrer'
        response['X-Content-Type-Options'] = 'nosniff'
        return response


class GuestReportOtpView(GuestReportBase):
    throttle_scope = 'service_report_otp'

    def post(self, request):
        form = GuestReportIdentity(data=request.data)
        form.is_valid(raise_exception=True)
        item = eligible_guest_request(form.validated_data['request_id'], form.validated_data['contact_phone'])
        timing = request_otp(phone_number=item.contact_phone, purpose=SERVICE_REPORT_PURPOSE,
            metadata={'request_id': str(item.public_id), 'revision': item.updated_at.isoformat()})
        return Response(timing)


class GuestReportVerifyView(GuestReportBase):
    throttle_scope = 'service_report_verify'

    def post(self, request):
        form = GuestReportVerification(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        # Validate eligibility without an outer atomic block: failed OTP attempts
        # must commit their counters even though verification returns an error.
        eligible_guest_request(data['request_id'], data['contact_phone'])
        metadata = verify_otp(phone_number=data['contact_phone'], purpose=SERVICE_REPORT_PURPOSE, code=data['otp'])
        with transaction.atomic():
            item = eligible_guest_request(data['request_id'], data['contact_phone'], lock=True)
            if metadata != {'request_id': str(item.public_id), 'revision': item.updated_at.isoformat()}:
                raise ValidationError({'otp': 'اطلاعات درخواست تغییر کرده است. کد تازه دریافت کنید.'})
            return Response({'report_token': token_for_report(item), 'expires_in': REPORT_ACCESS_SECONDS,
                'report': GuestServiceReportSerializer(item).data})


class GuestReportView(GuestReportBase):
    throttle_scope = 'service_report_read'

    def get(self, request, request_id):
        item = authorized_report(request, request_id)
        return Response(GuestServiceReportSerializer(item).data)


class GuestReportTextView(GuestReportBase):
    throttle_scope = 'service_report_read'

    def get(self, request, request_id):
        item = authorized_report(request, request_id)
        parts = [f'گزارش نهایی {item.get_service_type_display()}', f'کد پیگیری: {item.public_id}',
            f'خودرو: {item.vehicle_type}', f'تاریخ تکمیل: {item.completed_at.isoformat() if item.completed_at else "ثبت نشده"}',
            '', 'گزارش کارشناس:', item.expert_note or 'ثبت نشده', '', 'توضیح پشتیبانی:', item.admin_note or 'ثبت نشده']
        response = HttpResponse('\ufeff' + '\n'.join(parts), content_type='text/plain; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="service-report-{item.public_id}.txt"'
        response['Content-Security-Policy'] = "default-src 'none'; sandbox"
        return response


class GuestReportAttachmentView(GuestReportBase):
    throttle_scope = 'service_report_read'

    def get(self, request, request_id, attachment_id):
        item = authorized_report(request, request_id)
        attachment = get_object_or_404(ServiceReportAttachment, service_request=item, pk=attachment_id)
        return report_attachment_response(attachment)
