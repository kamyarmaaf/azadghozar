"""Read-only paid/free plan and receipt inspection; bounded cursor pages."""
from datetime import timedelta
from django.db.models import Q, Count, OuterRef, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.pagination import CursorPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from apps.accounts.search_utils import normalize_search, numeric_id, text_query
from apps.catalog.models import FreeListingPeriod
from .models import GalleryPlan, GalleryCycle, GalleryPurchase, GalleryAllocation, GalleryBoost, AgencyPin
from .gallery_plan import TIERS


class PlanInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=['paid', 'free', 'purchases'], default='paid')
    q = serializers.CharField(max_length=100, allow_blank=True, default='')
    status = serializers.ChoiceField(choices=['', 'active', 'expired', 'replaced', 'scheduled'], default='')
    tier = serializers.ChoiceField(choices=['', 'standard', 'pro', 'agency'], default='')
    term = serializers.ChoiceField(choices=['', '3', '6', '12'], default='')
    business = serializers.IntegerField(min_value=1, max_value=9223372036854775807, required=False)
    user = serializers.IntegerField(min_value=1, max_value=9223372036854775807, required=False)
    plan = serializers.IntegerField(min_value=1, max_value=9223372036854775807, required=False)


class PlanPages(CursorPagination):
    page_size = 25
    ordering = '-id'


def form_data(request):
    form = PlanInput(data=request.query_params)
    form.is_valid(raise_exception=True)
    return form.validated_data


def state(plan, now):
    if isinstance(plan, GalleryPlan) and plan.replaced_by_id:
        return 'replaced'
    if plan.starts_at > now:
        return 'scheduled'
    return 'active' if plan.ends_at > now else 'expired'


def status_query(status, now, prefix='', paid=True):
    if not status:
        return Q()
    if status == 'replaced':
        return Q(**{prefix+'replaced_by__isnull': False}) if paid else Q(pk__in=[])
    query = Q(**{prefix+'replaced_by__isnull': True}) if paid else Q()
    if status == 'active':
        query &= Q(**{prefix+'starts_at__lte': now, prefix+'ends_at__gt': now})
    elif status == 'expired':
        query &= Q(**{prefix+'ends_at__lte': now})
    else:
        query &= Q(**{prefix+'starts_at__gt': now})
    return query


def paid_query():
    paid = GalleryPurchase.objects.filter(plan_id=OuterRef('pk'), kind='plan').order_by('id').values('amount')[:1]
    return GalleryPlan.objects.select_related('business__owner', 'replaces').annotate(paid_amount=Subquery(paid))


def person(user):
    return {'id': user.pk, 'name': user.get_full_name().strip() or user.username,
        'phone': user.phone_number or '', 'username': user.username}


def quotas(plans, now):
    active = {p.pk: p for p in plans if state(p, now) == 'active'}
    cycle_map = {}
    for cycle in GalleryCycle.objects.filter(plan_id__in=active).values('id', 'plan_id', 'number', 'extra_credits'):
        plan = active[cycle['plan_id']]
        if cycle['number'] == min(plan.term_months-1, (now-plan.starts_at).days//30):
            cycle_map[plan.pk] = cycle
    cycle_ids = [c['id'] for c in cycle_map.values()]
    used = dict(GalleryAllocation.objects.filter(cycle_id__in=cycle_ids).filter(Q(consumed=True) | Q(listing__isnull=False) & ~Q(listing__status='rejected')).values('cycle_id').annotate(n=Count('id')).values_list('cycle_id', 'n'))
    boosts = dict(GalleryBoost.objects.filter(cycle_id__in=cycle_ids).values('cycle_id').annotate(n=Count('id')).values_list('cycle_id', 'n'))
    pins = dict(AgencyPin.objects.filter(cycle_id__in=cycle_ids).values('cycle_id').annotate(n=Count('id')).values_list('cycle_id', 'n'))
    result = {}
    for pk, plan in active.items():
        cycle = cycle_map.get(pk, {})
        rules = TIERS[plan.tier]
        number = min(plan.term_months-1, (now-plan.starts_at).days//30)
        limit = rules['listings'] + cycle.get('extra_credits', 0)
        cid = cycle.get('id')
        result[pk] = {'limit': limit, 'used': used.get(cid, 0), 'remaining': max(0, limit-used.get(cid, 0)),
            'boosts_remaining': max(0, rules['boosts']-boosts.get(cid, 0)),
            'pins_remaining': max(0, 10-pins.get(cid, 0)) if plan.tier == 'agency' else 0,
            'cycle_ends_at': min(plan.starts_at+timedelta(days=30*(number+1)), plan.ends_at)}
    return result


def plan_item(plan, now, quota_map):
    free = isinstance(plan, FreeListingPeriod)
    result = {'id': plan.pk, 'kind': 'free' if free else 'paid', 'status': state(plan, now),
        'tier': 'free' if free else plan.tier, 'term_months': 1 if free else plan.term_months,
        'starts_at': plan.starts_at, 'ends_at': plan.ends_at,
        'user': person(plan.user if free else plan.business.owner), 'business': None,
        'paid_amount': 0 if free else plan.paid_amount,
        'replaced_by_id': None if free else plan.replaced_by_id,
        'replaces_id': None if free else getattr(getattr(plan, 'replaces', None), 'pk', None),
        'quota': None}
    if free:
        if result['status'] == 'active':
            occupied = bool(plan.consumed or (plan.listing_id and plan.listing.status != 'rejected'))
            result['quota'] = {'limit': 1, 'used': int(occupied), 'remaining': int(not occupied), 'boosts_remaining': 0, 'pins_remaining': 0, 'cycle_ends_at': plan.ends_at}
    else:
        result['business'] = {'id': plan.business_id, 'name': plan.business.name, 'kind': plan.business.kind,
            'verification_status': plan.business.verification_status}
        result['quota'] = quota_map.get(plan.pk)
    return result


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_plans(request):
    data = form_data(request)
    kind, now = data['kind'], timezone.now()
    if kind == 'free':
        query = FreeListingPeriod.objects.select_related('user', 'listing')
        fields = ['user__first_name', 'user__last_name', 'user__username', 'user__phone_number']
        prefix = ''
    elif kind == 'paid':
        query = paid_query()
        fields = ['business__name', 'business__owner__first_name', 'business__owner__last_name', 'business__owner__username', 'business__owner__phone_number']
        prefix = ''
    else:
        query = GalleryPurchase.objects.select_related('user', 'plan__business')
        fields = ['user__first_name', 'user__last_name', 'user__username', 'user__phone_number', 'plan__business__name']
        prefix = 'plan__'
    query = query.filter(status_query(data['status'], now, prefix, kind != 'free'))
    text = normalize_search(data['q'])
    if text:
        condition = text_query(fields, text)
        if numeric_id(text):
            condition |= Q(pk=numeric_id(text))
        query = query.filter(condition)
    if 'user' in data:
        query = query.filter(**{('business__owner_id' if kind == 'paid' else 'user_id'): data['user']})
    if kind != 'free':
        if data['tier']: query = query.filter(**{prefix+'tier': data['tier']})
        if data['term']: query = query.filter(**{prefix+'term_months': int(data['term'])})
        if 'business' in data: query = query.filter(**{prefix+'business_id': data['business']})
        if kind == 'purchases' and 'plan' in data: query = query.filter(plan_id=data['plan'])
    pager = PlanPages()
    page = list(pager.paginate_queryset(query.order_by('-id'), request))
    if kind == 'purchases':
        items = [{'id': p.pk, 'kind': p.kind, 'user': person(p.user), 'business': {'id': p.plan.business_id, 'name': p.plan.business.name},
            'plan_id': p.plan_id, 'tier': p.tier, 'term_months': p.plan.term_months, 'status': state(p.plan, now),
            'amount': p.amount, 'initial_debit': p.initial_debit, 'sandbox_debit': p.sandbox_debit, 'created_at': p.created_at} for p in page]
    else:
        quota_map = quotas(page, now) if kind == 'paid' else {}
        items = [plan_item(p, now, quota_map) for p in page]
    response = pager.get_paginated_response(items)
    response['Cache-Control'] = 'private, no-store'
    return response


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_plan_detail(request, pk):
    data = form_data(request)
    if data['kind'] == 'purchases':
        raise serializers.ValidationError('نوع جزئیات معتبر نیست.')
    free = data['kind'] == 'free'
    plan = get_object_or_404(FreeListingPeriod.objects.select_related('user', 'listing') if free else paid_query(), pk=pk)
    now = timezone.now()
    response = Response(plan_item(plan, now, {} if free else quotas([plan], now)))
    response['Cache-Control'] = 'private, no-store'
    return response
