"""Business listing access follows current team rights across related APIs."""

import pytest
from django.urls import reverse
from apps.accounts.tokens import AccessToken

from apps.accounts.models import User
from apps.businesses.models import BusinessMembership, BusinessProfile
from apps.operations.models import ListingActivity
from apps.service_requests.models import ListingVisitRequest
from tests.api.test_listing_visit_requests_api import create_listing, future_slot


pytestmark = [pytest.mark.api, pytest.mark.security, pytest.mark.django_db]
ANALYTICS = "/api/v1/operations/analytics/"


def account(name, role=User.Role.SELLER):
    return User.objects.create_user(
        username=f"related-listing-{name}",
        role=role,
        is_phone_verified=True,
    )


def sign_in(client, user):
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(user)}")


def visit(listing, requester, hour=10):
    return ListingVisitRequest.objects.create(
        listing=listing,
        requester=requester,
        contact_name="Interested buyer",
        contact_phone="+989121112233",
        scheduled_for=future_slot(hour),
        requester_note="Private visit request",
    )


def visit_payload(listing, hour=11):
    return {
        "listing": listing.pk,
        "contact_name": "Interested buyer",
        "contact_phone": "+989121112233",
        "scheduled_for": future_slot(hour).isoformat(),
    }


def revoke_membership(membership, mode):
    if mode == "deleted":
        membership.delete()
    elif mode == "disabled":
        membership.status = BusinessMembership.Status.DISABLED
        membership.save(update_fields=["status"])
    else:
        membership.can_manage_listings = False
        membership.save(update_fields=["can_manage_listings"])


@pytest.fixture
def team():
    owner = account("owner", User.Role.GALLERY)
    creator = account("creator")
    business = BusinessProfile.objects.create(
        owner=owner,
        name="Related access gallery",
        slug="related-access-gallery",
        kind=BusinessProfile.Kind.GALLERY,
        verification_status=BusinessProfile.VerificationStatus.VERIFIED,
    )
    membership = BusinessMembership.objects.create(
        business=business,
        user=creator,
        status=BusinessMembership.Status.ACTIVE,
        can_manage_listings=True,
    )
    return owner, creator, business, membership


def test_company_owner_manages_employee_listing_visits_and_metrics(api_client, buyer_user, team):
    owner, creator, business, _ = team
    company_listing = create_listing(creator, business=business, view_count=17)
    personal_listing = create_listing(creator, view_count=99)
    company_visit = visit(company_listing, buyer_user)
    visit(personal_listing, buyer_user)
    ListingActivity.objects.bulk_create([
        ListingActivity(listing=company_listing, user=buyer_user, kind="view"),
        ListingActivity(listing=company_listing, user=buyer_user, kind="contact"),
        ListingActivity(listing=personal_listing, user=buyer_user, kind="view"),
    ])
    assert not BusinessMembership.objects.filter(business=business, user=owner).exists()
    sign_in(api_client, owner)

    visits = api_client.get(reverse("service_requests:visit-managed-list"))
    assert visits.status_code == 200
    assert {item["id"] for item in visits.data["results"]} == {str(company_visit.public_id)}
    changed = api_client.patch(
        reverse("service_requests:visit-managed-detail", kwargs={"request_id": company_visit.public_id}),
        {"status": "confirmed", "owner_note": "Company confirmed the appointment"},
        format="json",
    )
    assert changed.status_code == 200, changed.data
    company_visit.refresh_from_db()
    assert company_visit.status == ListingVisitRequest.Status.CONFIRMED

    analytics = api_client.get(ANALYTICS)
    assert analytics.status_code == 200
    assert analytics.data["totals"] == {"views": 1, "contacts": 1}
    summary = api_client.get(reverse("accounts:dashboard-summary"))
    assert summary.status_code == 200
    assert summary.data["metrics"]["listing_count"] == 1
    assert summary.data["metrics"]["total_views"] == 17


@pytest.mark.parametrize("revocation", ["disabled", "deleted", "permission_removed"])
def test_revoked_creator_loses_company_related_access_but_keeps_personal_access(
    api_client, buyer_user, team, revocation,
):
    _, creator, business, membership = team
    company_listing = create_listing(creator, business=business, view_count=23, price=9_000_000_000)
    personal_listing = create_listing(creator, view_count=7, price=2_000_000_000)
    company_visit = visit(company_listing, buyer_user)
    personal_visit = visit(personal_listing, buyer_user)
    ListingActivity.objects.bulk_create([
        ListingActivity(listing=company_listing, user=buyer_user, kind="view"),
        ListingActivity(listing=company_listing, user=buyer_user, kind="view"),
        ListingActivity(listing=company_listing, user=buyer_user, kind="contact"),
        ListingActivity(listing=personal_listing, user=buyer_user, kind="view"),
    ])
    sign_in(api_client, creator)
    before = api_client.get(reverse("service_requests:visit-managed-list"))
    assert before.status_code == 200
    assert {item["id"] for item in before.data["results"]} == {
        str(company_visit.public_id), str(personal_visit.public_id),
    }
    assert api_client.get(ANALYTICS).data["totals"] == {"views": 3, "contacts": 1}
    assert api_client.get(reverse("accounts:dashboard-summary")).data["metrics"]["listing_count"] == 2
    self_visit = api_client.post(
        reverse("service_requests:visit-create"), visit_payload(company_listing), format="json",
    )
    assert self_visit.status_code == 400

    # Keep the same signed token: membership rights must be read on each call.
    revoke_membership(membership, revocation)

    after = api_client.get(reverse("service_requests:visit-managed-list"))
    assert after.status_code == 200
    assert {item["id"] for item in after.data["results"]} == {str(personal_visit.public_id)}
    denied = api_client.patch(
        reverse("service_requests:visit-managed-detail", kwargs={"request_id": company_visit.public_id}),
        {"status": "confirmed", "owner_note": "Former employee response"},
        format="json",
    )
    assert denied.status_code == 404
    company_visit.refresh_from_db()
    assert company_visit.status == ListingVisitRequest.Status.PENDING
    assert company_visit.owner_note == ""
    allowed = api_client.patch(
        reverse("service_requests:visit-managed-detail", kwargs={"request_id": personal_visit.public_id}),
        {"status": "confirmed"},
        format="json",
    )
    assert allowed.status_code == 200, allowed.data
    analytics = api_client.get(ANALYTICS)
    assert analytics.status_code == 200
    assert analytics.data["totals"] == {"views": 1, "contacts": 0}
    assert sum(day["views"] for day in analytics.data["days"]) == 1
    summary = api_client.get(reverse("accounts:dashboard-summary"))
    assert summary.status_code == 200
    metrics = summary.data["metrics"]
    assert metrics["listing_count"] == metrics["active_listing_count"] == 1
    assert metrics["total_views"] == 7
    assert metrics["average_price"] == 2_000_000_000

    # A former manager can still act as an interested buyer on a public listing.
    requested = api_client.post(
        reverse("service_requests:visit-create"), visit_payload(company_listing), format="json",
    )
    assert requested.status_code == 201, requested.data
    mine = api_client.get(reverse("service_requests:visit-mine"))
    assert mine.status_code == 200
    assert {item["id"] for item in mine.data["results"]} == {requested.data["id"]}
    managed = api_client.get(reverse("service_requests:visit-managed-list"))
    assert {item["id"] for item in managed.data["results"]} == {str(personal_visit.public_id)}


@pytest.mark.parametrize("actor", ["owner", "manager"])
def test_current_company_managers_cannot_request_visit_for_employee_listing(api_client, team, actor):
    owner, creator, business, _ = team
    listing = create_listing(creator, business=business)
    if actor == "owner":
        user = owner
    else:
        user = account("another-manager")
        BusinessMembership.objects.create(
            business=business, user=user, can_manage_listings=True,
        )
    sign_in(api_client, user)

    response = api_client.post(
        reverse("service_requests:visit-create"), visit_payload(listing), format="json",
    )

    assert response.status_code == 400
    assert not ListingVisitRequest.objects.filter(listing=listing).exists()


@pytest.mark.parametrize("role", [User.Role.GALLERY, User.Role.AGENCY])
def test_business_member_summary_hides_listing_metrics_without_listing_permission(api_client, role):
    owner = account("business-role-owner", role)
    member = account("business-role-member", role)
    business = BusinessProfile.objects.create(
        owner=owner,
        name="Business role summary",
        slug="business-role-summary",
        kind=role,
        verification_status=BusinessProfile.VerificationStatus.VERIFIED,
    )
    membership = BusinessMembership.objects.create(
        business=business, user=member, can_manage_listings=True, can_manage_members=True,
    )
    create_listing(member, business=business, view_count=99)
    sign_in(api_client, member)
    before = api_client.get(reverse("accounts:dashboard-summary"))
    assert before.status_code == 200
    assert before.data["metrics"]["listing_count"] == 1
    assert before.data["metrics"]["total_views"] == 99

    membership.can_manage_listings = False
    membership.save(update_fields=["can_manage_listings"])

    after = api_client.get(reverse("accounts:dashboard-summary"))
    assert after.status_code == 200
    assert after.data["scope"] == "business"
    assert after.data["business"]["id"] == business.pk
    assert after.data["metrics"]["member_count"] == 1
    assert after.data["metrics"]["listing_count"] == 0
    assert after.data["metrics"]["active_listing_count"] == 0
    assert after.data["metrics"]["total_views"] == 0
    assert after.data["metrics"]["average_price"] == 0
