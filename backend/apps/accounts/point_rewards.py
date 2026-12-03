from uuid import UUID
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import CursorPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.utils import timezone
from apps.accounts.models import User, PointRedemption, PointListingCredit
from apps.operations.models import SiteSettings
from .services.point_rewards import point_totals, available_credits, boost_targets
from .search_utils import normalize_search, text_query


class RewardPagination(CursorPagination):
    page_size = 20
    ordering = '-id'


def private_response(data, status=200):
    response = Response(data, status=status)
    response['Cache-Control'] = 'private, no-store'
    return response


def receipt(item):
    return {'id': item.pk, 'kind': item.kind, 'label': item.get_kind_display(), 'cost': item.cost,
        'listing_id': item.listing_id, 'listing_label': item.listing_label, 'created_at': item.created_at}


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def rewards(request):
    config = SiteSettings.objects.filter(pk=1).first() or SiteSettings()
    return private_response({**point_totals(request.user), 'listing_credits': available_credits(request.user).count(),
        'rewards': [{'kind': kind, 'label': label, 'cost': cost, 'enabled': cost > 0} for kind, label, cost in [
            ('boost', 'یک بوست آگهی', config.point_boost_cost),
            ('listing_credit', 'یک اعتبار اضافه ثبت آگهی', config.point_listing_credit_cost)]]})


class RedeemInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=PointRedemption.Kind.choices)
    expected_cost = serializers.IntegerField(min_value=1, max_value=1000000)
    listing_id = serializers.IntegerField(min_value=1, max_value=9223372036854775807, required=False)
    confirmed = serializers.BooleanField()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def redeem(request):
    # Serialize spending while allowing concurrent FK inserts (e.g. admin audit).
    User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
    serializer = RedeemInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if not data['confirmed']:
        raise ValidationError('مصرف امتیاز نیازمند تأیید شماست.')
    try:
        key = UUID(request.headers.get('Idempotency-Key', ''))
    except (ValueError, TypeError):
        raise ValidationError('شناسه یکتای درخواست لازم است.')
    if (data['kind'] == 'boost') != ('listing_id' in data):
        raise ValidationError('برای بوست، آگهی را انتخاب کنید؛ اعتبار ثبت آگهی به انتخاب خودرو نیاز ندارد.')
    prior = PointRedemption.objects.filter(user=request.user, request_id=key).first()
    if prior:
        # Snapshot the target ID in the label-independent request, even if deleted.
        target = str(data.get('listing_id', ''))
        if prior.kind != data['kind'] or prior.cost != data['expected_cost'] or (prior.kind == 'boost' and str(prior.target_listing_id) != target):
            return private_response({'detail': 'شناسه درخواست برای مصرف دیگری استفاده شده است.'}, 409)
        return private_response({'receipt': receipt(prior), **point_totals(request.user), 'replayed': True})
    config, _ = SiteSettings.objects.get_or_create(pk=1)
    config = SiteSettings.objects.select_for_update().get(pk=config.pk)
    cost = config.point_boost_cost if data['kind'] == 'boost' else config.point_listing_credit_cost
    if not cost:
        return private_response({'detail': 'این مزیت فعلاً توسط مدیر غیرفعال است.'}, 409)
    if cost != data['expected_cost']:
        return private_response({'detail': 'هزینه امتیازی تغییر کرده است؛ دوباره بررسی و تأیید کنید.'}, 409)
    totals = point_totals(request.user)
    if totals['balance'] < cost:
        return private_response({'detail': 'امتیاز کافی ندارید.', **totals}, 409)
    listing = None
    if data['kind'] == 'boost':
        listing = get_object_or_404(boost_targets(request.user).select_for_update(of=('self',)), pk=data['listing_id'])
        listing.boosted_at = timezone.now()
        listing.save(update_fields=['boosted_at'])
    item = PointRedemption.objects.create(user=request.user, request_id=key, kind=data['kind'], cost=cost,
        listing=listing, target_listing_id=listing.pk if listing else None,
        listing_label=f'{listing.brand_name} {listing.model_name}'[:250] if listing else '')
    if data['kind'] == 'listing_credit':
        PointListingCredit.objects.create(user=request.user, redemption=item)
    return private_response({'receipt': receipt(item), **point_totals(request.user), 'replayed': False}, 201)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def redemptions(request):
    pagination = RewardPagination()
    page = pagination.paginate_queryset(PointRedemption.objects.filter(user=request.user), request)
    response = pagination.get_paginated_response([receipt(item) for item in page])
    response['Cache-Control'] = 'private, no-store'
    return response


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def targets(request):
    query = boost_targets(request.user)
    q = request.query_params.get('q', '').strip()
    if len(q) > 100:
        raise ValidationError('جست‌وجو حداکثر ۱۰۰ نویسه است.')
    if q:
        query = query.filter(text_query(['brand_name', 'model_name', 'trim_name'], normalize_search(q)))
    pagination = RewardPagination()
    page = pagination.paginate_queryset(query.only('id', 'brand_name', 'model_name', 'trim_name'), request)
    response = pagination.get_paginated_response([{'id': item.pk, 'label': f'{item.brand_name} {item.model_name} {item.trim_name}'.strip()} for item in page])
    response['Cache-Control'] = 'private, no-store'
    return response
