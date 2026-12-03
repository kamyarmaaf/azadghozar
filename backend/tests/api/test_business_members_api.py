from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import close_old_connections
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile, BusinessMembership

pytestmark = [pytest.mark.api, pytest.mark.django_db]


def business(suffix):
    owner = User.objects.create_user(username="owner-" + suffix, role="gallery")
    profile = BusinessProfile.objects.create(owner=owner, name=suffix, slug=suffix, kind="gallery", verification_status="verified")
    return owner, profile


def employee(suffix="1"):
    return User.objects.create_user(username="employee-" + suffix, phone_number="+98912" + suffix.zfill(7), role="buyer")


def detail(member):
    return reverse("businesses:business-member-detail", kwargs={"member_id": member.pk})


def payload(user, **extra):
    return {"phone_number": user.phone_number, "role": "sales", "can_manage_listings": False, **extra}


@pytest.mark.parametrize("phone", ["09120000001", "+989120000001", "00989120000001", "۰۹۱۲۰۰۰۰۰۰۱"])
def test_add_normalizes_phone(api_client, phone):
    owner, profile = business("one")
    user = employee()
    api_client.force_authenticate(owner)
    response = api_client.post(reverse("businesses:business-members"), {**payload(user), "phone_number": phone}, format="json")
    assert response.status_code == 201
    assert response.data["user"] == user.pk
    assert BusinessMembership.objects.filter(business=profile, user=user).count() == 1


def test_duplicate_add_does_not_silently_overwrite_permissions(api_client):
    owner, profile = business("one")
    user = employee()
    member = BusinessMembership.objects.create(business=profile, user=user, can_manage_listings=False)
    api_client.force_authenticate(owner)
    response = api_client.post(reverse("businesses:business-members"), payload(user, can_manage_listings=True), format="json")
    assert response.status_code == 400
    member.refresh_from_db()
    assert not member.can_manage_listings


def test_member_permission_scoping_and_grant_limits(api_client):
    owner, profile = business("one")
    _, other = business("two")
    manager = employee()
    target = employee("2")
    actor = BusinessMembership.objects.create(business=profile, user=manager, can_manage_members=True, can_manage_listings=False)
    outsider = BusinessMembership.objects.create(business=other, user=employee("3"))
    api_client.force_authenticate(manager)
    assert api_client.patch(detail(actor), {"can_manage_listings": True}, format="json").status_code == 400
    assert api_client.post(reverse("businesses:business-members"), payload(target, can_manage_listings=True), format="json").status_code == 400
    allowed = api_client.post(reverse("businesses:business-members"), payload(target), format="json")
    assert allowed.status_code == 201
    for method in (api_client.get, api_client.delete):
        assert method(detail(outsider)).status_code == 404
    actor.can_manage_members = False
    actor.save()
    assert api_client.get(reverse("businesses:business-members")).status_code == 403
    assert api_client.patch(detail(actor), {"can_manage_members": True}, format="json").status_code == 403
    assert api_client.delete(detail(outsider)).status_code == 403


def test_owner_can_edit_disable_reactivate_and_delete_member(api_client):
    owner, profile = business("one")
    user = employee()
    member = BusinessMembership.objects.create(business=profile, user=user, can_manage_members=True)
    api_client.force_authenticate(owner)
    response = api_client.patch(detail(member), {"role": "listing_manager", "can_manage_members": False, "status": "disabled"}, format="json")
    assert response.status_code == 200
    api_client.force_authenticate(user)
    assert api_client.get(reverse("businesses:business-dashboard")).status_code == 403
    api_client.force_authenticate(owner)
    assert api_client.patch(detail(member), {"status": "active"}, format="json").status_code == 200
    assert api_client.delete(detail(member)).status_code == 204
    assert User.objects.filter(pk=user.pk).exists()
    api_client.force_authenticate(user)
    assert api_client.get(reverse("businesses:business-dashboard")).status_code == 403


def test_reactivation_cannot_create_two_active_businesses(api_client):
    owner, profile = business("one")
    _, other = business("two")
    user = employee()
    disabled = BusinessMembership.objects.create(business=profile, user=user, status="disabled")
    BusinessMembership.objects.create(business=other, user=user)
    api_client.force_authenticate(owner)
    assert api_client.patch(detail(disabled), {"status": "active"}, format="json").status_code == 400
    assert api_client.post(reverse("businesses:business-members"), payload(user), format="json").status_code == 400
    disabled.refresh_from_db()
    assert disabled.status == "disabled"


def test_member_list_follows_cursor_and_is_scoped(api_client):
    owner, profile = business("one")
    _, other = business("two")
    rows = [BusinessMembership.objects.create(business=profile, user=employee(str(i))) for i in range(1, 24)]
    BusinessMembership.objects.create(business=other, user=employee("24"))
    api_client.force_authenticate(owner)
    page = api_client.get(reverse("businesses:business-members"))
    assert len(page.data["results"]) == 20
    second = api_client.get(page.data["next"])
    ids = [row["id"] for row in page.data["results"] + second.data["results"]]
    assert len(ids) == len(set(ids)) == 23
    assert set(ids) == {row.pk for row in rows}
    assert second.data["next"] is None


@pytest.mark.django_db(transaction=True)
def test_concurrent_add_to_two_businesses_creates_one_active_membership():
    owner_a, _ = business("one")
    owner_b, _ = business("two")
    user = employee()
    barrier = Barrier(2)
    def add(owner):
        close_old_connections()
        try:
            client = APIClient()
            client.force_authenticate(owner)
            barrier.wait(timeout=10)
            return client.post(reverse("businesses:business-members"), payload(user), format="json").status_code
        finally:
            close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(add, [owner_a, owner_b]))
    assert sorted(results) == [201, 400]
    assert BusinessMembership.objects.filter(user=user, status="active").count() == 1


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_member_search_is_server_side_paginated_and_scoped(api_client, kind):
    owner, profile = business('search-'+kind)
    owner.role = kind; owner.save(update_fields=['role'])
    profile.kind = kind; profile.save(update_fields=['kind'])
    _, other = business('outside-search')
    for index in range(1, 24):
        user = employee(str(index))
        user.first_name = 'عضو'; user.last_name = 'SearchGroup'; user.save()
        BusinessMembership.objects.create(business=profile, user=user)
    outside = employee('24')
    outside.first_name = 'عضو'; outside.last_name = 'SearchGroup'; outside.save()
    BusinessMembership.objects.create(business=other, user=outside)
    api_client.force_authenticate(owner)
    url = reverse('businesses:business-members')
    result = api_client.get(url, {'q': 'عضو SearchGroup', 'page_size': 20})
    assert result.status_code == 200 and len(result.data['results']) == 20
    second = api_client.get(result.data['next'])
    assert len(second.data['results']) == 3 and second.data['previous']
    assert outside.pk not in [item['user'] for item in result.data['results']+second.data['results']]
    previous = api_client.get(second.data['previous'])
    assert [item['id'] for item in previous.data['results']] == [item['id'] for item in result.data['results']]
    phone = api_client.get(url, {'q': '۰۹۱۲۰۰۰۰۰۰۱'})
    assert len(phone.data['results']) == 1 and phone.data['results'][0]['phone_number'] == '+989120000001'
    username = api_client.get(url, {'q': 'employee-23'})
    assert len(username.data['results']) == 1
    assert api_client.get(url, {'q': 'no-such-member'}).data['results'] == []
    assert api_client.get(url, {'q': 'x'*101}).status_code == 400
