"""Django Admin and the site must spend the same quota and publication lifetime."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from types import SimpleNamespace
from uuid import uuid4

import pytest
from django import forms
from django.contrib.admin.models import LogEntry
from django.db import close_old_connections, connection
from django.test import Client
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import PointListingCredit, PointRedemption, User
from apps.businesses.models import BusinessProfile, GalleryAllocation, GalleryCycle, GalleryPlan
from apps.catalog import admin as catalog_admin, views
from apps.catalog.models import FreeListingPeriod, VehicleListing, VehicleListingImage
from apps.catalog.publication import approve_listing
from apps.operations.models import ListingAlertPublication, Notification
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
LIST = '/api/v1/catalog/listings/'


def pending(owner, **values):
    return create_active_listing(owner, status='pending', published_at=None, **values)


@pytest.fixture
def moderation(settings, tmp_path):
    settings.CELERY_ENABLED = False
    settings.MEDIA_ROOT = tmp_path
    owner = User.objects.create(username='publication-owner', role='seller', is_phone_verified=True)
    staff = User.objects.create(username='publication-admin', is_staff=True, is_superuser=True)
    listing = pending(owner)
    for index in range(5):
        VehicleListingImage.objects.create(listing=listing, file=f'listings/moderation/{index}.webp', sort_order=index)
    now = timezone.now()
    period = FreeListingPeriod.objects.create(user=owner, listing=listing, starts_at=now, ends_at=now + timedelta(days=30))
    client = Client()
    client.force_login(staff)
    api = APIClient()
    api.force_authenticate(staff)
    return SimpleNamespace(owner=owner, staff=staff, listing=listing, period=period, client=client, api=api)


def form_data(client, listing):
    url = reverse('admin:catalog_vehiclelisting_change', args=[listing.pk])
    response = client.get(url)
    assert response.status_code == 200
    form = response.context['adminform'].form
    data = {}
    for name, field in form.fields.items():
        if isinstance(field, forms.FileField):
            continue
        value = form[name].value()
        data[name] = 'on' if value is True else '' if value is None or value is False else value
    for inline in response.context['inline_admin_formsets']:
        formset = inline.formset
        prefix = formset.prefix
        data.update({f'{prefix}-TOTAL_FORMS': str(formset.total_form_count()), f'{prefix}-INITIAL_FORMS': str(formset.initial_form_count()),
            f'{prefix}-MIN_NUM_FORMS': '0', f'{prefix}-MAX_NUM_FORMS': '1000'})
        for index, image_form in enumerate(formset.initial_forms):
            image = image_form.instance
            data.update({f'{prefix}-{index}-id': str(image.pk), f'{prefix}-{index}-listing': str(listing.pk), f'{prefix}-{index}-sort_order': str(image.sort_order)})
    return url, data


def bulk(item, action='approve_selected', ids=None):
    return item.client.post(reverse('admin:catalog_vehiclelisting_changelist'), {
        'action': action, '_selected_action': ids or [item.listing.pk], 'index': '0',
    })


@pytest.mark.parametrize('entry,flags', [
    ('api', (False, False)), ('form', (True, False)), ('approve_selected', (False, False)),
    ('publish_as_instant', (True, False)), ('publish_as_special', (False, True)),
])
def test_all_publication_paths_consume_the_reserved_slot_and_set_thirty_days(moderation, entry, flags):
    item = moderation
    if entry == 'api':
        result = item.api.post(f'{LIST}{item.listing.pk}/approve/', {'campaign': 'regular'}, format='json')
        assert result.status_code == 200, result.data
    elif entry == 'form':
        url, data = form_data(item.client, item.listing)
        data.update(status='active', approval_campaign='instant')
        result = item.client.post(url, data)
        assert result.status_code == 302, result.context and result.context.get('errors')
    else:
        assert bulk(item, entry).status_code == 302
        assert LogEntry.objects.filter(object_id=str(item.listing.pk)).exists()
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert item.listing.status == 'active'
    assert item.period.consumed and item.period.listing_id == item.listing.pk
    assert item.listing.expires_at - item.listing.published_at == timedelta(days=30)
    assert (item.listing.is_instant_sale, item.listing.is_special_sale) == flags
    assert Notification.objects.filter(user=item.owner).count() == 1
    assert ListingAlertPublication.objects.filter(listing=item.listing).count() == 1


@pytest.mark.parametrize('entry', ['form', 'bulk'])
@pytest.mark.parametrize('reason', ['no-plan', 'quota-used', 'expired-ad'])
def test_admin_cannot_publish_without_entitlement_or_renew_an_expired_ad(moderation, entry, reason):
    item = moderation
    if reason == 'no-plan':
        item.period.delete()
    elif reason == 'quota-used':
        other = pending(item.owner, model_name='Already allocated')
        FreeListingPeriod.objects.filter(pk=item.period.pk).update(consumed=True, listing=other)
    else:
        VehicleListing.objects.filter(pk=item.listing.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    before = FreeListingPeriod.objects.values().first()
    if entry == 'form':
        url, data = form_data(item.client, item.listing)
        data['status'] = 'active'
        result = item.client.post(url, data)
        assert result.status_code == 200 and result.context['adminform'].form.errors
    else:
        assert bulk(item).status_code == 302
    item.listing.refresh_from_db()
    assert item.listing.status == 'pending' and item.listing.published_at is None
    assert FreeListingPeriod.objects.values().first() == before
    assert not Notification.objects.filter(user=item.owner).exists()
    assert not ListingAlertPublication.objects.exists()


def test_bulk_reports_partial_success_and_never_republishes_active_sold_or_expired(moderation):
    item = moderation
    other_owner = User.objects.create(username='no-plan-owner', role='seller')
    invalid = pending(other_owner)
    sold = pending(item.owner)
    expired = pending(item.owner)
    VehicleListing.objects.filter(pk=sold.pk).update(status='sold')
    VehicleListing.objects.filter(pk=expired.pk).update(status='expired')
    selected = [item.listing.pk, invalid.pk, sold.pk, expired.pk]
    response = bulk(item, ids=selected)
    assert response.status_code == 302
    item.listing.refresh_from_db()
    original_dates = item.listing.published_at, item.listing.expires_at
    assert item.listing.status == 'active'
    assert dict(VehicleListing.objects.filter(pk__in=selected).values_list('pk', 'status')) == {
        item.listing.pk: 'active', invalid.pk: 'pending', sold.pk: 'sold', expired.pk: 'expired',
    }
    assert bulk(item, 'publish_as_special', selected).status_code == 302
    item.listing.refresh_from_db()
    assert (item.listing.published_at, item.listing.expires_at) == original_dates
    assert not item.listing.is_special_sale
    assert Notification.objects.filter(user=item.owner).count() == 1


def test_form_cannot_forge_dates_identity_or_extend_on_reapproval(moderation):
    item = moderation
    deadline = timezone.now() + timedelta(days=7)
    VehicleListing.objects.filter(pk=item.listing.pk).update(expires_at=deadline)
    assert bulk(item).status_code == 302
    item.listing.refresh_from_db()
    assert item.listing.expires_at == deadline
    assert bulk(item, 'mark_pending').status_code == 302
    url, data = form_data(item.client, item.listing)
    data.update(status='active', owner=item.staff.pk, published_at_0='2030-01-01', published_at_1='00:00:00', expires_at_0='2031-01-01', expires_at_1='00:00:00')
    assert item.client.post(url, data).status_code == 302
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert item.listing.expires_at == deadline and item.listing.owner_id == item.owner.pk
    assert item.period.consumed and FreeListingPeriod.objects.count() == 1


def test_first_approval_caps_a_legacy_future_deadline(moderation):
    item = moderation
    VehicleListing.objects.filter(pk=item.listing.pk).update(expires_at=timezone.now() + timedelta(days=365))
    assert item.api.post(f'{LIST}{item.listing.pk}/approve/').status_code == 200
    item.listing.refresh_from_db()
    assert item.listing.expires_at - item.listing.published_at == timedelta(days=30)


def test_new_active_form_and_forged_inline_status_cannot_bypass_approval(moderation):
    item = moderation
    model_admin = catalog_admin.VehicleListingAdmin
    assert not model_admin.list_editable
    url, data = form_data(item.client, item.listing)
    add_url = reverse('admin:catalog_vehiclelisting_add')
    data.update(status='active', owner=item.owner.pk)
    data['images-TOTAL_FORMS'] = data['images-INITIAL_FORMS'] = '0'
    response = item.client.post(add_url, data)
    assert response.status_code == 200
    assert response.context['adminform'].form.non_field_errors()
    response = item.client.post(reverse('admin:catalog_vehiclelisting_changelist'), {
        '_save': 'Save', 'form-TOTAL_FORMS': '1', 'form-INITIAL_FORMS': '1',
        'form-0-id': item.listing.pk, 'form-0-status': 'active',
    })
    assert response.status_code == 200
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert VehicleListing.objects.count() == 1 and item.listing.status == 'pending' and not item.period.consumed


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_company_approval_consumes_its_allocation_even_after_creator_leaves(moderation, kind):
    item = moderation
    company_owner = User.objects.create(username='paid-owner', role=kind)
    profile = BusinessProfile.objects.create(owner=company_owner, kind=kind, slug='publication-company', name='Publication company', verification_status='verified')
    plan = GalleryPlan.objects.create(business=profile, tier='agency' if kind == 'agency' else 'pro', starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=90))
    cycle = GalleryCycle.objects.create(plan=plan, number=0)
    VehicleListing.objects.filter(pk=item.listing.pk).update(business=profile, requested_instant_sale=True)
    allocation = GalleryAllocation.objects.create(listing=item.listing, cycle=cycle)
    assert bulk(item).status_code == 302
    allocation.refresh_from_db()
    item.period.refresh_from_db()
    item.listing.refresh_from_db()
    assert allocation.consumed and item.listing.status == 'active'
    assert item.listing.is_instant_sale and not item.listing.is_special_sale
    assert GalleryAllocation.objects.count() == 1 and not item.period.consumed


def test_full_gallery_quota_and_suspended_business_are_not_bypassed(moderation):
    item = moderation
    profile = BusinessProfile.objects.create(owner=item.owner, kind='gallery', slug='full-gallery', name='Full gallery', verification_status='verified')
    plan = GalleryPlan.objects.create(business=profile, starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=90))
    cycle = GalleryCycle.objects.create(plan=plan, number=0)
    listings = VehicleListing.objects.bulk_create([
        VehicleListing(owner=item.owner, business=profile, status='active', brand_name='Toyota', model_name=f'Allocated {index}',
            production_year=2024, mileage=0, price_type='contact', plate_type='national') for index in range(18)
    ])
    GalleryAllocation.objects.bulk_create([GalleryAllocation(cycle=cycle, listing=listing, consumed=True) for listing in listings])
    VehicleListing.objects.filter(pk=item.listing.pk).update(business=profile)
    assert bulk(item).status_code == 302
    item.listing.refresh_from_db()
    assert item.listing.status == 'pending' and GalleryAllocation.objects.count() == 18
    BusinessProfile.objects.filter(pk=profile.pk).update(verification_status='suspended')
    assert bulk(item).status_code == 302
    item.period.refresh_from_db()
    item.listing.refresh_from_db()
    assert item.listing.status == 'pending' and not item.period.consumed


def test_approval_can_consume_one_point_credit_without_spending_the_base_slot_twice(moderation):
    item = moderation
    previous = pending(item.owner)
    FreeListingPeriod.objects.filter(pk=item.period.pk).update(consumed=True, listing=previous)
    redemption = PointRedemption.objects.create(user=item.owner, request_id=uuid4(), kind='listing_credit', cost=20)
    credit = PointListingCredit.objects.create(user=item.owner, redemption=redemption, listing=item.listing, free_period=item.period)
    assert bulk(item).status_code == 302
    credit.refresh_from_db()
    item.period.refresh_from_db()
    item.listing.refresh_from_db()
    assert credit.consumed and item.listing.status == 'active' and item.period.listing_id == previous.pk
    assert PointListingCredit.objects.count() == PointRedemption.objects.count() == 1


def test_invalid_inline_form_does_not_consume_quota(moderation):
    item = moderation
    url, data = form_data(item.client, item.listing)
    data.update(status='active')
    data['images-0-id'] = ''
    response = item.client.post(url, data)
    assert response.status_code == 200
    item.period.refresh_from_db()
    item.listing.refresh_from_db()
    assert not item.period.consumed and item.listing.status == 'pending' and not ListingAlertPublication.objects.exists()


def test_failed_publication_rolls_back_quota_and_status(moderation, monkeypatch):
    item = moderation
    original_save = VehicleListing.save

    def fail_after_quota(listing, *args, **kwargs):
        if listing.pk == item.listing.pk and listing.status == 'active':
            raise RuntimeError('Publication storage unavailable')
        return original_save(listing, *args, **kwargs)

    monkeypatch.setattr(VehicleListing, 'save', fail_after_quota)
    with pytest.raises(RuntimeError):
        approve_listing(item.listing.pk)
    item.period.refresh_from_db()
    item.listing.refresh_from_db()
    assert not item.period.consumed and item.listing.status == 'pending' and item.listing.expires_at is None


def test_admin_save_failure_rolls_back_the_whole_form_and_shows_a_message(moderation, monkeypatch):
    item = moderation
    url, data = form_data(item.client, item.listing)
    before = item.listing.description
    data.update(status='active', description='unsaved description')

    def lose_entitlement_during_save(*args, **kwargs):
        approve_listing(*args, **kwargs)
        raise PermissionDenied('اعتبار اشتراک تغییر کرده است. دوباره بررسی کنید.')

    monkeypatch.setattr(catalog_admin, 'approve_listing', lose_entitlement_during_save)
    result = item.client.post(url, data, follow=True)
    assert result.status_code == 200
    assert 'اعتبار اشتراک تغییر کرده است' in result.content.decode()
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert item.listing.status == 'pending' and item.listing.description == before
    assert not item.period.consumed and item.listing.expires_at is None
    assert not Notification.objects.filter(user=item.owner).exists()
    assert not ListingAlertPublication.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_api_and_admin_cannot_both_spend_the_last_free_slot(moderation, monkeypatch):
    assert connection.vendor == 'postgresql'
    item = moderation
    FreeListingPeriod.objects.filter(pk=item.period.pk).update(listing=None)
    other = pending(item.owner)
    gate = Barrier(2)

    def concurrent_approval(*args, **kwargs):
        gate.wait(timeout=25)
        return approve_listing(*args, **kwargs)

    monkeypatch.setattr(catalog_admin, 'approve_listing', concurrent_approval)
    monkeypatch.setattr(views, 'approve_listing', concurrent_approval)

    def run(entry):
        close_old_connections()
        try:
            if entry == 'api':
                api = APIClient()
                api.force_authenticate(item.staff)
                return api.post(f'{LIST}{item.listing.pk}/approve/').status_code
            client = Client()
            client.force_login(item.staff)
            return bulk(SimpleNamespace(client=client, listing=other)).status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run, ['api', 'admin']))
    assert results[0] in (200, 403) and results[1] == 302
    assert VehicleListing.objects.filter(status='active').count() == 1
    item.period.refresh_from_db()
    winner = VehicleListing.objects.get(status='active')
    assert item.period.consumed and item.period.listing_id == winner.pk
    assert winner.expires_at - winner.published_at == timedelta(days=30)
