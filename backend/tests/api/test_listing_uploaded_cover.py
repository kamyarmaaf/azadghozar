"""A fresh image can become the cover in the same edit without dropping old images."""
from datetime import timedelta
from types import SimpleNamespace

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalog.models import FreeListingPeriod, VehicleListing, VehicleListingImage
from tests.api.test_catalog_api import create_active_listing, listing_payload

pytestmark = pytest.mark.django_db
LIST = '/api/v1/catalog/listings/'


@pytest.fixture
def cover_listing(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.CELERY_ENABLED = False
    owner = User.objects.create(username='uploaded-cover-owner', role='seller', is_phone_verified=True)
    listing = create_active_listing(owner, status='pending', published_at=None)
    for index, upload in enumerate(listing_payload()['images']):
        VehicleListingImage.objects.create(listing=listing, file=upload, sort_order=index, file_size=upload.size, mime_type='image/webp')
    now = timezone.now()
    period = FreeListingPeriod.objects.create(user=owner, listing=listing, starts_at=now, ends_at=now + timedelta(days=30))
    client = APIClient()
    client.force_authenticate(owner)
    return SimpleNamespace(owner=owner, listing=listing, period=period, client=client, root=tmp_path)


def snapshot(item):
    return (VehicleListing.objects.values().get(pk=item.listing.pk),
        list(item.listing.images.order_by('id').values()),
        list(FreeListingPeriod.objects.filter(user=item.owner).values()),
        {str(path.relative_to(item.root)): path.read_bytes() for path in item.root.rglob('*') if path.is_file()})


@pytest.mark.parametrize('selected', [0, 2])
def test_new_cover_preserves_retained_order_and_is_saved_in_the_same_edit(cover_listing, selected):
    item = cover_listing
    old = list(item.listing.images.order_by('sort_order', 'id'))
    retained = [image.pk for image in reversed(old[1:])]
    response = item.client.patch(f'{LIST}{item.listing.pk}/', {
        'retained_image_ids': retained, 'images': listing_payload()['images'][:3], 'cover_upload_index': selected,
    }, format='multipart')
    assert response.status_code == 200, response.data
    new = list(item.listing.images.exclude(pk__in=retained).order_by('id'))
    expected = [new[selected].pk, *retained, *[image.pk for index, image in enumerate(new) if index != selected]]
    assert [row['id'] for row in response.data['image_files']] == expected
    assert list(item.listing.images.values_list('id', flat=True)) == expected
    assert list(item.listing.images.values_list('sort_order', flat=True)) == list(range(7))
    assert not item.listing.images.filter(pk=old[0].pk).exists()
    assert all(item.listing.images.get(pk=pk).file.name == next(image.file.name for image in old if image.pk == pk) for pk in retained)


@pytest.mark.parametrize('invalid,upload_count', [(-1, 1), (1, 1), (9, 2), ('bad', 1), (0, 0)])
def test_bad_cover_selection_has_no_listing_quota_or_storage_side_effects(cover_listing, invalid, upload_count):
    item = cover_listing
    before = snapshot(item)
    payload = {'cover_upload_index': invalid}
    if upload_count:
        payload['images'] = listing_payload()['images'][:upload_count]
    response = item.client.patch(f'{LIST}{item.listing.pk}/', payload, format='multipart')
    assert response.status_code == 400, response.data
    assert 'cover_upload_index' in response.data
    assert snapshot(item) == before


def test_new_listing_can_select_a_later_upload_as_its_cover(cover_listing):
    item = cover_listing
    # A rejected unconsumed reservation can be reused, as before this change.
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='rejected')
    payload = listing_payload()
    payload['cover_upload_index'] = 4
    response = item.client.post(LIST, payload, format='multipart')
    assert response.status_code == 201, response.data
    fresh = VehicleListing.objects.get(pk=response.data['id'])
    assert fresh.images.first().pk == fresh.images.order_by('-pk').first().pk
    assert list(fresh.images.values_list('sort_order', flat=True)) == list(range(5))


def test_replacing_all_images_can_choose_a_new_cover(cover_listing):
    item = cover_listing
    old = list(item.listing.images.values_list('pk', flat=True))
    response = item.client.patch(f'{LIST}{item.listing.pk}/', {
        'clear_existing_images': True, 'images': listing_payload()['images'], 'cover_upload_index': 3,
    }, format='multipart')
    assert response.status_code == 200, response.data
    created = list(item.listing.images.order_by('pk'))
    assert item.listing.images.first().pk == created[3].pk
    assert not item.listing.images.filter(pk__in=old).exists()
    assert list(item.listing.images.values_list('sort_order', flat=True)) == list(range(5))


def test_cover_is_retained_on_reload_and_used_by_public_cards(cover_listing, staff_user):
    item = cover_listing
    edited = item.client.patch(f'{LIST}{item.listing.pk}/', {
        'images': listing_payload()['images'][:1], 'cover_upload_index': 0,
    }, format='multipart')
    assert edited.status_code == 200, edited.data
    chosen = item.listing.images.order_by('-id').first()
    reloaded = item.client.get(f'{LIST}{item.listing.pk}/')
    assert reloaded.data['image_files'][0]['id'] == chosen.pk
    item.client.force_authenticate(staff_user)
    assert item.client.post(f'{LIST}{item.listing.pk}/approve/').status_code == 200
    item.client.force_authenticate(None)
    public = item.client.get(LIST, {'summary': 'true'})
    row = next(row for row in public.data['results'] if row['id'] == item.listing.pk)
    assert row['cover_image'].endswith(chosen.file.name)
