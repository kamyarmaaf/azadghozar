from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AuthSession, OtpChallenge, PhoneNumberChange, User
from .serializers import PhoneNumberSerializer
from .services.otp import PHONE_CHANGE_CURRENT_PURPOSE, PHONE_CHANGE_NEW_PURPOSE, normalize_phone_number, request_otp, verify_otp
from .sessions import require_live_session


class PhoneChangeConflict(APIException):
    status_code = 409
    default_detail = 'این درخواست تغییر شماره دیگر قابل استفاده نیست؛ دوباره شروع کنید.'


class StageInput(serializers.Serializer):
    stage = serializers.ChoiceField(choices=('current', 'new'))


class CodeInput(StageInput):
    otp = serializers.RegexField(regex=r'^\d{6}$', max_length=6, error_messages={'invalid': 'کد تأیید باید ۶ رقم باشد.'})


def stage_of(change):
    if change.completed_at: return 'complete'
    if change.cancelled_at: return 'cancelled'
    if change.expires_at <= timezone.now(): return 'expired'
    return 'current' if change.old_phone and not change.current_verified_at else 'new'


def code_target(change, stage):
    return (change.old_phone, PHONE_CHANGE_CURRENT_PURPOSE) if stage == 'current' else (change.new_phone, PHONE_CHANGE_NEW_PURPOSE)


def binding(change, stage):
    return {'phone_change_id': str(change.pk), 'user_id': change.user_id, 'session_id': str(change.session_id), 'stage': stage}


def state(change):
    stage = stage_of(change)
    payload = {'id': str(change.pk), 'stage': stage, 'old_phone': change.old_phone, 'new_phone': change.new_phone, 'expires_at': change.expires_at, 'otp_expires_at': None, 'resend_at': None}
    if stage in ('current', 'new'):
        phone, purpose = code_target(change, stage)
        challenge = OtpChallenge.objects.filter(phone_number=phone, purpose=purpose).first()
        if challenge:
            payload['resend_at'] = challenge.cooldown_until
            own_code = isinstance(challenge.metadata, dict) and all(challenge.metadata.get(key) == value for key, value in binding(change, stage).items())
            if own_code and challenge.consumed_at is None and challenge.expires_at > timezone.now():
                payload['otp_expires_at'] = min(challenge.expires_at, change.expires_at)
    return payload


def available_number(user, phone):
    if (user.phone_number or '') == phone:
        raise ValidationError({'phone_number': 'شماره جدید باید با شماره فعلی متفاوت باشد.'})
    national = '0' + phone[3:]
    aliases = {phone, phone[1:], '00' + phone[1:], national}
    for digits in ('۰۱۲۳۴۵۶۷۸۹', '٠١٢٣٤٥٦٧٨٩'):
        aliases.update(value.translate(str.maketrans('0123456789', digits)) for value in list(aliases))
    if User.objects.exclude(pk=user.pk).filter(Q(phone_number=phone) | Q(username__in=aliases)).exists():
        raise ValidationError({'phone_number': 'این شماره برای حساب دیگری ثبت شده است.'})


def locked_user(request):
    user = User.objects.select_for_update().get(pk=request.user.pk)
    session = require_live_session(request.auth, user, lock=True)
    return user, session


def locked_change(request, pk, *, required_stage=None):
    user, session = locked_user(request)
    change = get_object_or_404(PhoneNumberChange.objects.select_for_update(), pk=pk, user=user, session=session)
    if stage_of(change) not in ('current', 'new') or (user.phone_number or '') != change.old_phone:
        raise PhoneChangeConflict()
    if required_stage is not None and stage_of(change) != required_stage:
        raise PhoneChangeConflict('مرحله تأیید تغییر کرده است؛ وضعیت درخواست را به‌روزرسانی کنید.')
    return user, change


class PrivatePhoneView(APIView):
    permission_classes = (IsAuthenticated,)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        response['X-Robots-Tag'] = 'noindex'
        return response


class StartPhoneChange(PrivatePhoneView):
    @transaction.atomic
    def post(self, request):
        form = PhoneNumberSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        user, session = locked_user(request)
        phone = form.validated_data['phone_number']
        available_number(user, phone)
        now = timezone.now()
        active = PhoneNumberChange.objects.filter(user=user, session=session, new_phone=phone, old_phone=user.phone_number or '', completed_at__isnull=True, cancelled_at__isnull=True, expires_at__gt=now).first()
        if active: return Response(state(active))
        recent = PhoneNumberChange.objects.filter(user=user, created_at__gte=now - timedelta(hours=1)).count()
        if recent >= getattr(settings, 'PHONE_CHANGE_MAX_REQUESTS_PER_HOUR', 5):
            raise ValidationError({'detail': 'تعداد درخواست‌های تغییر شماره زیاد است؛ یک ساعت بعد دوباره تلاش کنید.'})
        PhoneNumberChange.objects.filter(user=user, completed_at__isnull=True, cancelled_at__isnull=True).update(cancelled_at=now)
        change = PhoneNumberChange.objects.create(user=user, session=session, old_phone=user.phone_number or '', new_phone=phone, expires_at=now + timedelta(seconds=600))
        return Response(state(change), status=201)


class PhoneChangeDetail(PrivatePhoneView):
    def get(self, request, pk):
        session = require_live_session(request.auth, request.user)
        change = get_object_or_404(PhoneNumberChange, pk=pk, user=request.user, session=session)
        return Response(state(change))

    @transaction.atomic
    def delete(self, request, pk):
        _, change = locked_change(request, pk)
        change.cancelled_at = timezone.now()
        change.save(update_fields=['cancelled_at'])
        return Response(status=204)


class SendPhoneChangeCode(PrivatePhoneView):
    def post(self, request, pk):
        form = StageInput(data=request.data)
        form.is_valid(raise_exception=True)
        stage = form.validated_data['stage']
        with transaction.atomic():
            user, change = locked_change(request, pk, required_stage=stage)
            available_number(user, change.new_phone)
        # No user/session row lock is held while the provider sends a message.
        phone, purpose = code_target(change, stage)
        request_otp(phone_number=phone, purpose=purpose, metadata=binding(change, stage))
        change.refresh_from_db()
        return Response(state(change), status=202)


class VerifyPhoneChangeCode(PrivatePhoneView):
    def post(self, request, pk):
        form = CodeInput(data=request.data)
        form.is_valid(raise_exception=True)
        stage = form.validated_data['stage']
        error = None
        payload = None
        with transaction.atomic():
            user, change = locked_change(request, pk, required_stage=stage)
            available_number(user, change.new_phone)
            phone, purpose = code_target(change, stage)
            try:
                verify_otp(phone_number=phone, purpose=purpose, code=form.validated_data['otp'], expected_metadata=binding(change, stage))
            except ValidationError as failure:
                # Commit attempt counters before returning a validation error.
                error = failure
            else:
                if stage == 'current':
                    change.current_verified_at = timezone.now()
                    change.save(update_fields=['current_verified_at'])
                    payload = state(change)
                else:
                    try:
                        with transaction.atomic():
                            try: phone_username = normalize_phone_number(user.username) == change.old_phone
                            except ValidationError: phone_username = False
                            user.phone_number = change.new_phone
                            user.is_phone_verified = True
                            fields = ['phone_number', 'is_phone_verified']
                            if phone_username:
                                user.username = change.new_phone
                                fields.append('username')
                            user.save(update_fields=fields)
                    except IntegrityError:
                        error = ValidationError({'phone_number': 'این شماره هم‌زمان برای حساب دیگری ثبت شد؛ شماره دیگری انتخاب کنید.'})
                    else:
                        change.completed_at = timezone.now()
                        change.save(update_fields=['completed_at'])
                        AuthSession.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=timezone.now())
                        from .views import create_authentication_response
                        payload = {**state(change), 'authentication': create_authentication_response(user)}
        if error is not None: raise error
        return Response(payload)
