from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Avg, Count, Exists, F, OuterRef
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, Throttled
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from .models import BusinessMembership, BusinessProfile, BusinessReview
from .permissions import accessible_business


class ReviewPagination(PageNumberPagination):
    page_size = 12


class ReviewWriteThrottle(UserRateThrottle):
    scope = 'business-review-write'
    rate = '20/hour'


def throttle(request):
    limiter = ReviewWriteThrottle()
    if not limiter.allow_request(request, None):
        raise Throttled(wait=limiter.wait(), detail='تعداد تغییرات نظر بیش از حد مجاز است؛ بعداً تلاش کنید.')


def visible_reviews():
    affiliation = BusinessMembership.objects.filter(
        business_id=OuterRef('business_id'), user_id=OuterRef('author_id'), status='active',
    )
    return BusinessReview.objects.filter(status='approved', author__is_active=True).exclude(
        author_id=F('business__owner_id'),
    ).annotate(affiliated=Exists(affiliation)).filter(affiliated=False)


def summary(queryset):
    data = queryset.aggregate(count=Count('pk'), average=Avg('rating'))
    return {'count': data['count'], 'average': round(data['average'], 1) if data['average'] is not None else None}


def item(review, audience='public'):
    private = audience != 'public'
    show_reply = audience in ('business', 'admin') or review.reply_status == 'approved'
    result = {
        'id': review.pk, 'rating': review.rating, 'text': review.text,
        'author_name': review.author.get_full_name().strip() or 'کاربر آزادگذر',
        'created_at': review.created_at, 'updated_at': review.updated_at,
        'reply': review.reply if show_reply else '',
        'replied_at': review.replied_at if show_reply else None,
    }
    if private:
        result.update(version=review.version, status=review.status, reply_status=review.reply_status,
                      business_name=review.business.name, business_slug=review.business.slug, business_kind=review.business.kind)
    if audience in ('author', 'admin'):
        result['moderation_note'] = review.moderation_note
    if audience in ('business', 'admin'):
        result['reply_note'] = review.reply_note
    if audience == 'admin':
        result.update(reviewed_at=review.reviewed_at, reply_reviewed_at=review.reply_reviewed_at)
    return result


def private_response(data=None, status=200):
    response = Response(data, status=status)
    response['Cache-Control'] = 'private, no-store'
    return response


def page(request, queryset, audience='public', stats=None):
    pager = ReviewPagination()
    rows = pager.paginate_queryset(queryset.select_related('author', 'business').only(
        'id', 'author_id', 'business_id', 'rating', 'text', 'created_at', 'updated_at', 'reply', 'replied_at',
        'version', 'status', 'reply_status', 'moderation_note', 'reply_note', 'reviewed_at', 'reply_reviewed_at',
        'author__id', 'author__first_name', 'author__last_name', 'business__id', 'business__name', 'business__slug', 'business__kind',
    ), request)
    response = pager.get_paginated_response([item(row, audience) for row in rows])
    if stats is not None:
        response.data['summary'] = stats
    response['Cache-Control'] = 'private, no-store' if audience != 'public' else 'no-store'
    return response


class ReviewInput(serializers.Serializer):
    rating = serializers.IntegerField(min_value=1, max_value=5)
    text = serializers.CharField(min_length=5, max_length=2000)
    version = serializers.IntegerField(min_value=1, required=False)


def check_version(review, data):
    form = VersionInput(data=data)
    form.is_valid(raise_exception=True)
    return review.version == form.validated_data['version']


class VersionInput(serializers.Serializer):
    version = serializers.IntegerField(min_value=1)


def author_can_write(user, business):
    if not user.is_active or not user.is_phone_verified:
        raise PermissionDenied('برای ثبت نظر، شماره موبایل حساب را تأیید کنید.')
    if business.owner_id == user.pk or BusinessMembership.objects.filter(business=business, user=user, status='active').exists():
        raise PermissionDenied('مالک و اعضای مجموعه نمی‌توانند به مجموعهٔ خود امتیاز دهند.')
    if business.verification_status != 'verified':
        raise PermissionDenied('ثبت نظر برای این مجموعه در دسترس نیست.')


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def public_reviews(request, slug):
    business = get_object_or_404(BusinessProfile, slug=slug, verification_status='verified')
    if request.method == 'GET':
        queryset = visible_reviews().filter(business=business)
        return page(request, queryset, stats=summary(queryset))
    if not request.user.is_authenticated:
        return private_response({'detail': 'برای ثبت نظر وارد حساب شوید.'}, 401)
    author_can_write(request.user, business)
    throttle(request)
    form = ReviewInput(data=request.data)
    form.is_valid(raise_exception=True)
    with transaction.atomic():
        get_user_model().objects.select_for_update().get(pk=request.user.pk)
        if BusinessReview.objects.filter(business=business, author=request.user).exists():
            return private_response({'detail': 'نظر شما قبلاً ثبت شده است؛ همان نظر را ویرایش کنید.'}, 409)
        values = {key: value for key, value in form.validated_data.items() if key != 'version'}
        review = BusinessReview.objects.create(business=business, author=request.user, **values)
    return private_response(item(review, 'author'), 201)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def own_review(request, slug):
    business = get_object_or_404(BusinessProfile, slug=slug)
    if request.method == 'GET':
        review = BusinessReview.objects.filter(business=business, author=request.user).select_related('author', 'business').first()
        return private_response(item(review, 'author') if review else None)
    throttle(request)
    with transaction.atomic():
        review = get_object_or_404(BusinessReview.objects.select_for_update(), business=business, author=request.user)
        if not check_version(review, request.data):
            return private_response({'detail': 'این نظر تغییر کرده است؛ اطلاعات را به‌روز کنید.'}, 409)
        if request.method == 'DELETE':
            review.delete()
            return private_response(status=204)
        author_can_write(request.user, business)
        form = ReviewInput(data=request.data)
        form.is_valid(raise_exception=True)
        for key in ('rating', 'text'):
            setattr(review, key, form.validated_data[key])
        review.status = 'pending'; review.moderation_note = ''
        review.reviewed_at = None; review.reviewed_by = None
        # An old reply must be reviewed again after the customer's text changes.
        review.reply_status = 'pending'; review.reply_note = ''
        review.reply_reviewed_at = None; review.reply_reviewed_by = None
        review.version += 1; review.save()
        return private_response(item(review, 'author'))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def business_reviews(request):
    business = accessible_business(request.user)
    queryset = visible_reviews().filter(business=business)
    return page(request, queryset, 'business', stats=summary(queryset))


class ReplyInput(VersionInput):
    text = serializers.CharField(min_length=2, max_length=2000)


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def business_reply(request, pk):
    business = accessible_business(request.user, manage_listings=True)
    if business.verification_status != 'verified':
        raise PermissionDenied('پاسخ‌گویی فقط برای مجموعهٔ تأییدشده فعال است.')
    throttle(request)
    with transaction.atomic():
        review = get_object_or_404(BusinessReview.objects.select_for_update(),
                                  pk__in=visible_reviews().filter(business=business).values('pk'), pk=pk)
        if not check_version(review, request.data):
            return private_response({'detail': 'نظر یا پاسخ تغییر کرده است؛ اطلاعات را به‌روز کنید.'}, 409)
        text = ''
        if request.method == 'POST':
            form = ReplyInput(data=request.data); form.is_valid(raise_exception=True)
            text = form.validated_data['text']
        review.reply = text; review.reply_status = 'pending'; review.reply_note = ''
        review.replied_at = timezone.now() if text else None
        review.reply_reviewed_at = None; review.reply_reviewed_by = None
        review.version += 1; review.save()
        return private_response(item(review, 'business'))


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_reviews(request):
    queryset = BusinessReview.objects.all().order_by('-id')
    state = request.query_params.get('status', 'pending')
    if state == 'reply_pending':
        queryset = queryset.filter(status='approved', reply_status='pending').exclude(reply='')
    elif state in ('pending', 'approved', 'rejected'):
        queryset = queryset.filter(status=state)
    elif state != 'all':
        raise serializers.ValidationError({'detail': 'وضعیت معتبر نیست.'})
    return page(request, queryset, 'admin')


class ModerationInput(VersionInput):
    target = serializers.ChoiceField(choices=['review', 'reply'])
    status = serializers.ChoiceField(choices=['approved', 'rejected'])
    note = serializers.CharField(max_length=1000, allow_blank=True, required=False, default='')

    def validate(self, attrs):
        if attrs['status'] == 'rejected' and not attrs['note'].strip():
            raise serializers.ValidationError({'note': 'دلیل منتشرنشدن را بنویسید.'})
        return attrs


@api_view(['PATCH'])
@permission_classes([IsAdminUser])
def moderate_review(request, pk):
    form = ModerationInput(data=request.data); form.is_valid(raise_exception=True)
    data = form.validated_data
    with transaction.atomic():
        review = get_object_or_404(BusinessReview.objects.select_for_update(), pk=pk)
        if review.version != data['version']:
            return private_response({'detail': 'متن تغییر کرده است؛ پیش از تأیید دوباره آن را بررسی کنید.'}, 409)
        if data['status'] == 'approved' and review.business.verification_status != 'verified':
            raise serializers.ValidationError({'detail': 'مجموعه هنوز تأیید نشده است.'})
        if data['target'] == 'reply':
            if not review.reply or review.status != 'approved':
                raise serializers.ValidationError({'detail': 'نظر منتشرشده و پاسخ ثبت‌شده لازم است.'})
            review.reply_status = data['status']; review.reply_note = data['note']
            review.reply_reviewed_at = timezone.now(); review.reply_reviewed_by = request.user
        else:
            review.status = data['status']; review.moderation_note = data['note']
            review.reviewed_at = timezone.now(); review.reviewed_by = request.user
        review.version += 1; review.save()
        return private_response(item(review, 'admin'))
