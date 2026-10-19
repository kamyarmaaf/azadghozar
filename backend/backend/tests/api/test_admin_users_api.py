import pytest
from django.urls import reverse

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile


@pytest.mark.api
@pytest.mark.django_db
def test_user_directory_is_staff_only(api_client, buyer_user, staff_user):
    url = reverse("accounts:admin-users")
    assert api_client.get(url).status_code == 401
    api_client.force_authenticate(user=buyer_user)
    assert api_client.get(url).status_code == 403
    api_client.force_authenticate(user=staff_user)
    assert api_client.get(url).status_code == 200


@pytest.mark.api
@pytest.mark.django_db
def test_user_directory_paginates_without_a_count_query(
    api_client, staff_user, django_assert_max_num_queries
):
    users = [
        User(username=f"buyer-{index}", role=User.Role.BUYER)
        for index in range(57)
    ]
    User.objects.bulk_create(users)
    api_client.force_authenticate(user=staff_user)
    url = reverse("accounts:admin-users")
    with django_assert_max_num_queries(1):
        first = api_client.get(url, {"page_size": 20, "role": "buyer"})
    assert first.status_code == 200
    assert len(first.data["results"]) == 20
    assert first.data["next"]
    assert "count" not in first.data
    with django_assert_max_num_queries(1):
        second = api_client.get(first.data["next"])
    assert second.status_code == 200
    assert len(second.data["results"]) == 20
    assert set(item["id"] for item in first.data["results"]).isdisjoint(
        item["id"] for item in second.data["results"]
    )


@pytest.mark.api
@pytest.mark.django_db
def test_search_uses_exact_normalized_phone_and_status_filter(api_client, staff_user):
    person = User.objects.create_user(
        username="seller-001",
        phone_number="+989121234567",
        role=User.Role.SELLER,
        is_active=False,
        first_name="سارا",
    )
    api_client.force_authenticate(user=staff_user)
    response = api_client.get(
        reverse("accounts:admin-users"),
        {"phone": "۰۹۱۲۱۲۳۴۵۶۷", "role": "seller", "active": "false"},
    )
    assert response.status_code == 200
    assert [item["id"] for item in response.data["results"]] == [person.id]
    assert response.data["results"][0]["display_name"] == "سارا"


@pytest.mark.api
@pytest.mark.django_db
def test_admin_user_details_are_read_only_and_exclude_secrets(api_client, staff_user):
    member = User.objects.create_user(username="other-user", role=User.Role.BUYER)
    url = reverse("accounts:admin-user-detail", kwargs={"pk": member.pk})
    assert api_client.get(url).status_code == 401
    api_client.force_authenticate(user=member)
    assert api_client.get(url).status_code == 403
    api_client.force_authenticate(user=staff_user)
    response = api_client.get(url)
    assert response.status_code == 200
    assert set(response.data) == {
        "id", "display_name", "phone_number", "role", "role_label",
        "is_phone_verified", "is_active", "is_staff", "date_joined",
        "username", "first_name", "last_name", "email", "last_login",
        "province", "city", "address", "preferred_contact_method",
        "preferred_contact_method_label", "profile_completed_at",
        "terms_accepted_at", "business_name", "business_phone",
        "business_description", "business_profile",
    }
    assert response.data["business_profile"] is None
    assert response.data["last_login"] is None
    assert response["Cache-Control"] == "no-store, private"
    assert api_client.patch(url, {"is_staff": False}).status_code == 405
    assert api_client.post(reverse("accounts:admin-users"), {"is_staff": True}).status_code == 405


@pytest.mark.api
@pytest.mark.django_db
def test_admin_users_rejects_invalid_filters_and_caps_page_size(api_client, staff_user):
    User.objects.bulk_create(
        [User(username=f"bulk-user-{index}") for index in range(58)]
    )
    api_client.force_authenticate(user=staff_user)
    url = reverse("accounts:admin-users")
    for params in ({"role": "superuser"}, {"active": "yes"}, {"phone": "123"}):
        assert api_client.get(url, params).status_code == 400
    response = api_client.get(url, {"page_size": 5000})
    assert response.status_code == 200
    assert len(response.data["results"]) == 50


@pytest.mark.api
@pytest.mark.django_db
def test_details_return_the_selected_account_without_expanding_the_list(
    api_client, staff_user, django_assert_max_num_queries,
):
    first = User.objects.create_user(
        username="detail-first", first_name="مینا", last_name="احمدی",
        email="first@example.test", phone_number="+989121000011",
        province="تهران", city="تهران", address="نشانی کاربر اول",
        role=User.Role.BUYER, preferred_contact_method="chat",
    )
    second = User.objects.create_user(
        username="detail-second", first_name="رضا", email="second@example.test",
        phone_number="+989121000012", role=User.Role.SELLER, is_active=False,
    )
    api_client.force_authenticate(user=staff_user)
    for member in (first, second):
        with django_assert_max_num_queries(1):
            response = api_client.get(
                reverse("accounts:admin-user-detail", kwargs={"pk": member.pk}),
            )
        assert response.status_code == 200
        assert response.data["id"] == member.pk
        assert response.data["email"] == member.email
        assert response.data["first_name"] == member.first_name
        assert response.data["phone_number"] == member.phone_number
        assert response.data["address"] == member.address
        assert response.data["is_active"] == member.is_active
        assert not {"password", "groups", "user_permissions", "is_superuser"}.intersection(response.data)
    response = api_client.get(reverse("accounts:admin-users"))
    assert "email" not in response.data["results"][0]
    assert "business_profile" not in response.data["results"][0]
    assert api_client.get(
        reverse("accounts:admin-user-detail", kwargs={"pk": second.pk + 1000}),
    ).status_code == 404


@pytest.mark.api
@pytest.mark.django_db
@pytest.mark.parametrize("kind", ["gallery", "agency"])
def test_details_include_registered_business_and_role_documents(
    api_client, staff_user, django_assert_max_num_queries, kind,
):
    owner = User.objects.create_user(username=f"detail-{kind}", role=kind)
    business = BusinessProfile.objects.create(
        owner=owner, kind=kind, name="کسب‌وکار آزمایشی", slug=f"detail-{kind}",
        phone="02112345678", city="تهران", postal_code="1234567890",
        license_number="G-123", license_issuer="مرجع نمایشگاه",
        company_registration_number="A-123", import_license_number="IMPORT-123",
        represented_brands=["BMW"],
    )
    api_client.force_authenticate(user=staff_user)
    with django_assert_max_num_queries(1):
        response = api_client.get(
            reverse("accounts:admin-user-detail", kwargs={"pk": owner.pk}),
        )
    assert response.status_code == 200
    details = response.data["business_profile"]
    assert details["id"] == business.pk
    assert details["name"] == business.name
    assert details["postal_code"] == business.postal_code
    assert details["kind"] == kind
    assert details["kind_label"] == business.get_kind_display()
    assert details["verification_status_label"] == business.get_verification_status_display()
    if kind == "gallery":
        assert details["license_number"] == "G-123"
        assert details["import_license_number"] == ""
    else:
        assert details["company_registration_number"] == "A-123"
        assert details["import_license_number"] == "IMPORT-123"
        assert details["represented_brands"] == ["BMW"]
        assert details["license_number"] == ""
