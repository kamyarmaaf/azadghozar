from uuid import uuid4

import pytest
from django.urls import reverse

from apps.accounts.models import User
from apps.catalog.models import BodyType, Brand, VehicleModel, VehicleTrim
from apps.operations.models import AdminAuditEvent
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
KINDS = ('brands', 'models', 'trims', 'body-types')
ROUTES = dict(zip(KINDS, ('brand', 'vehicle-model', 'vehicle-trim', 'body-type')))
MODELS = dict(zip(KINDS, (Brand, VehicleModel, VehicleTrim, BodyType)))


@pytest.fixture
def editor(api_client, settings):
    settings.CELERY_ENABLED = False
    api_client.force_authenticate(User.objects.create(username='catalog-editor', role='admin', is_staff=True))
    return api_client


@pytest.fixture
def tree():
    token = uuid4().hex[:8]
    brand = Brand.objects.create(name='Brand ' + token, name_fa='برند ' + token, slug='brand-' + token)
    model = VehicleModel.objects.create(brand=brand, name='Model ' + token, name_fa='مدل ' + token, slug='model-' + token)
    trim = VehicleTrim.objects.create(vehicle_model=model, name='Trim ' + token, slug='trim-' + token)
    body = BodyType.objects.create(name='بدنه ' + token)
    return dict(zip(KINDS, (brand, model, trim, body)))


def listing_url(kind):
    return reverse('catalog:' + ROUTES[kind] + '-list')


def detail_url(kind, item):
    return reverse('catalog:' + ROUTES[kind] + '-detail', kwargs={'pk' if kind == 'body-types' else 'slug': item.pk if kind == 'body-types' else item.slug})


@pytest.mark.parametrize('kind', KINDS)
def test_admin_create_edit_deactivate_and_audit(editor, tree, kind):
    token = uuid4().hex[:10]
    data = {'name': 'New ' + token, 'is_active': True, 'sort_order': 7}
    if kind != 'body-types': data['slug'] = 'new-' + token
    if kind == 'models': data['brand'] = tree['brands'].pk
    if kind == 'trims': data.update(vehicle_model=tree['models'].pk, production_start_year=2020, production_end_year=2024)
    created = editor.post(listing_url(kind), data, format='multipart')
    assert created.status_code == 201, created.data
    item = MODELS[kind].objects.get(pk=created.data['id'])
    meta = editor.options(listing_url(kind)).data['actions']['POST']
    assert 'name' in meta and 'is_active' in meta
    changed = editor.patch(detail_url(kind, item), {'is_active': False, 'expected_updated_at': created.data['updated_at']}, format='multipart')
    assert changed.status_code == 200 and not changed.data['is_active']
    assert changed['Cache-Control'] == 'private, no-store'
    assert AdminAuditEvent.objects.filter(area='content', target_type='کاتالوگ خودرو', target_id=str(item.pk)).count() == 2
    editor.force_authenticate(None)
    assert editor.get(detail_url(kind, item)).status_code == 404


@pytest.mark.parametrize('kind', KINDS)
def test_search_status_and_bounded_pages_work_before_pagination(editor, tree, kind):
    token = uuid4().hex[:8]
    for i in range(43):
        values = {'name': f'Search-{token}-{i:03d}', 'is_active': i % 2 == 0}
        if kind != 'body-types': values['slug'] = f'search-{token}-{i}'
        if kind == 'models': values['brand'] = tree['brands']
        if kind == 'trims': values['vehicle_model'] = tree['models']
        MODELS[kind].objects.create(**values)
    query = {'q': 'Search-' + token, 'page_size': 20, 'ordering': 'oldest'}
    first = editor.get(listing_url(kind), query)
    second = editor.get(listing_url(kind), {**query, 'page': 2})
    assert first.status_code == second.status_code == 200
    assert len(first.data['results']) == len(second.data['results']) == 20
    assert first.data['count'] == 43
    assert not {row['id'] for row in first.data['results']}.intersection(row['id'] for row in second.data['results'])
    filtered = editor.get(listing_url(kind), {**query, 'active': 'false'})
    assert filtered.data['count'] == 21 and all(not row['is_active'] for row in filtered.data['results'])
    for invalid in ({'active': 'invalid'}, {'ordering': 'invalid'}, {'q': 'x' * 101}):
        assert editor.get(listing_url(kind), invalid).status_code == 400


@pytest.mark.parametrize('kind', KINDS)
def test_stale_and_invalid_versions_do_not_overwrite_newer_records(editor, tree, kind):
    item = tree[kind]; old = editor.get(detail_url(kind, item)).data['updated_at']
    assert editor.patch(detail_url(kind, item), {'sort_order': 9, 'expected_updated_at': old}, format='json').status_code == 200
    assert editor.patch(detail_url(kind, item), {'sort_order': 3, 'expected_updated_at': old}, format='json').status_code == 409
    for value in ('invalid', '2030-99-99T12:00:00Z', '2030-01-01T12:00:00'):
        assert editor.patch(detail_url(kind, item), {'expected_updated_at': value, 'sort_order': 2}, format='json').status_code == 400
    item.refresh_from_db(); assert item.sort_order == 9


@pytest.mark.parametrize('kind', KINDS)
def test_names_used_by_existing_listings_are_preserved(editor, tree, kind):
    owner = User.objects.create(username='existing-catalog-listing-owner', role='seller')
    item = tree[kind]
    listing = create_active_listing(owner, brand_name=tree['brands'].name, model_name=tree['models'].name, trim_name=tree['trims'].name, body_type=tree['body-types'].name)
    original = (listing.brand_name, listing.model_name, listing.trim_name, listing.body_type)
    response = editor.patch(detail_url(kind, item), {'name': item.name + ' renamed'}, format='json')
    assert response.status_code == 400 and 'name' in response.data
    assert editor.patch(detail_url(kind, item), {'is_active': False}, format='json').status_code == 200
    listing.refresh_from_db(); assert (listing.brand_name, listing.model_name, listing.trim_name, listing.body_type) == original


def test_hierarchy_and_public_identifiers_remain_stable(editor, tree):
    other_brand = Brand.objects.create(name='Other Brand', slug='other-parent-brand')
    other_model = VehicleModel.objects.create(brand=other_brand, name='Other Model', slug='other-parent-model')
    assert editor.patch(detail_url('models', tree['models']), {'brand': other_brand.pk}, format='json').status_code == 400
    assert editor.patch(detail_url('trims', tree['trims']), {'vehicle_model': other_model.pk}, format='json').status_code == 400
    assert editor.patch(detail_url('brands', tree['brands']), {'slug': 'replacement-slug'}, format='json').status_code == 400
    assert editor.patch(detail_url('brands', tree['brands']), {'is_active': False}, format='json').status_code == 200
    editor.force_authenticate(None)
    for kind in ('models', 'trims'):
        assert editor.get(detail_url(kind, tree[kind])).status_code == 404


@pytest.mark.parametrize('kind', KINDS)
def test_nonstaff_cannot_manage_catalog(editor, tree, kind):
    editor.force_authenticate(User.objects.create(username='catalog-buyer', role='buyer'))
    assert editor.patch(detail_url(kind, tree[kind]), {'is_active': False}, format='json').status_code == 403
    assert editor.post(listing_url(kind), {'name': 'Untrusted'}, format='json').status_code == 403
