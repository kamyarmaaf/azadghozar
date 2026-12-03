"""Explicit, audited account-access changes; unrelated profile/financial data stay untouched."""
from django.db import OperationalError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from .admin_users import AdminUserSerializer
from .models import AuthSession, RoleChangeRequest, User
from .sessions import require_live_session


class AccessConflict(APIException):
    status_code = 409
    default_detail = 'اطلاعات مجموعه هم‌زمان در حال ویرایش است؛ وضعیت تازه را دریافت و دوباره تلاش کنید.'


def access_version(user):
    value = f'{user.pk}:{user.role}:{user.is_active}:{user.is_staff}:{user.is_superuser}:{user.access_revision}:{user.password}'
    return salted_hmac('accounts.admin_user_access', value, algorithm='sha256').hexdigest()


def management_reason(actor, target):
    if not actor.is_active or not actor.is_staff or not (actor.is_superuser or actor.role == User.Role.ADMIN):
        return 'مدیریت دسترسی کاربران فقط برای مدیر سامانه مجاز است.'
    if actor.pk == target.pk:
        return 'نقش و وضعیت حساب خودتان از این بخش قابل تغییر نیست.'
    if target.is_superuser:
        return 'حساب مدیر ارشد از این بخش قابل تغییر نیست.'
    if not actor.is_superuser and (target.is_staff or target.role == User.Role.ADMIN):
        return 'تغییر حساب مدیران به دسترسی مدیر ارشد نیاز دارد.'
    return ''


def access_data(actor, target):
    reason = management_reason(actor, target)
    return {
        'user': AdminUserSerializer(target).data,
        'can_manage': not reason,
        'reason': reason,
        'version': access_version(target),
        'roles': [{'value': value, 'label': label} for value, label in User.Role.choices if actor.is_superuser or value != User.Role.ADMIN],
    }


class AccessChange(serializers.Serializer):
    role = serializers.ChoiceField(choices=User.Role.choices, required=False)
    is_active = serializers.BooleanField(required=False)
    version = serializers.RegexField(r'^[a-f0-9]{64}$')
    admin_note = serializers.CharField(min_length=5, max_length=1000)

    def validate(self, attrs):
        if set(self.initial_data) - set(self.fields):
            raise serializers.ValidationError('فقط نقش، وضعیت حساب و دلیل تغییر قابل ارسال هستند.')
        if 'role' not in attrs and 'is_active' not in attrs:
            raise serializers.ValidationError('نقش یا وضعیت حساب را مشخص کنید.')
        return attrs


class AdminUserAccessView(APIView):
    permission_classes = (IsAdminUser,)

    def get(self, request, pk):
        target = get_object_or_404(User, pk=pk)
        return Response(access_data(request.user, target))

    def patch(self, request, pk):
        form = AccessChange(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        with transaction.atomic():
            # A consistent lock order also serializes actor permission changes.
            locked = {user.pk: user for user in User.objects.select_for_update().filter(pk__in=[request.user.pk, pk]).order_by('pk')}
            actor = locked.get(request.user.pk)
            target = locked.get(pk)
            if target is None:
                from rest_framework.exceptions import NotFound
                raise NotFound('کاربر پیدا نشد.')
            if actor is None:
                raise PermissionDenied('دسترسی مدیر تغییر کرده است.')
            reason = management_reason(actor, target)
            if reason:
                raise PermissionDenied(reason)
            if request.auth is not None:
                require_live_session(request.auth, actor)
            if not constant_time_compare(data['version'], access_version(target)):
                return Response({'detail': 'اطلاعات دسترسی کاربر تغییر کرده است؛ وضعیت تازه را دریافت کنید.'}, status=409)
            new_role = data.get('role', target.role)
            new_active = data.get('is_active', target.is_active)
            if new_role == User.Role.ADMIN and not actor.is_superuser:
                raise PermissionDenied('اعطای نقش مدیر سامانه به دسترسی مدیر ارشد نیاز دارد.')
            role_changed = new_role != target.role
            if not role_changed and new_active == target.is_active:
                raise serializers.ValidationError('تغییری در نقش یا وضعیت حساب انتخاب نشده است.')
            profile = None
            if role_changed:
                from apps.businesses.models import BusinessProfile
                try:
                    with transaction.atomic():
                        # Other business review paths may already hold this row.
                        profile = BusinessProfile.objects.select_for_update(nowait=True).filter(owner=target).first()
                except OperationalError as error:
                    cause = error.__cause__
                    if getattr(cause, 'sqlstate', getattr(cause, 'pgcode', None)) == '55P03':
                        raise AccessConflict() from error
                    raise
            target.role = new_role
            target.is_active = new_active
            if role_changed:
                target.is_staff = new_role == User.Role.ADMIN
            target.access_revision += 1
            target.save(update_fields=['role', 'is_active', 'is_staff', 'access_revision'])
            now = timezone.now()
            AuthSession.objects.filter(user=target, revoked_at__isnull=True).update(revoked_at=now)
            if role_changed:
                from apps.businesses.models import BusinessProfile
                from apps.businesses.services import ensure_business_profile
                if profile is not None:
                    if new_role in (User.Role.GALLERY, User.Role.AGENCY):
                        profile.kind = new_role
                    profile.verification_status = BusinessProfile.VerificationStatus.SUSPENDED
                    profile.verification_note = 'به علت تغییر نقش توسط مدیر، تأیید مجدد اطلاعات مجموعه لازم است.'
                    profile.verified_at = None
                    profile.save(update_fields=['kind', 'verification_status', 'verification_note', 'verified_at', 'updated_at'])
                else:
                    ensure_business_profile(target)
            if role_changed or not new_active:
                RoleChangeRequest.objects.filter(user=target, status=RoleChangeRequest.Status.PENDING).update(
                    status=RoleChangeRequest.Status.REJECTED, reviewed_by=actor, reviewed_at=now, updated_at=now,
                    admin_note='به علت تغییر مستقیم نقش یا وضعیت حساب توسط مدیر، این درخواست بسته شد. ' + data['admin_note'],
                )
            from apps.operations.models import Notification
            Notification.objects.create(user=target, title='نقش یا وضعیت حساب شما توسط مدیر تغییر کرد.', body=f"نقش: {target.get_role_display() or 'تعیین‌نشده'}\nوضعیت حساب: {'فعال' if target.is_active else 'غیرفعال'}\nتوضیح مدیر: {data['admin_note']}")
            return Response(access_data(actor, target))

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        response['X-Robots-Tag'] = 'noindex'
        return response
