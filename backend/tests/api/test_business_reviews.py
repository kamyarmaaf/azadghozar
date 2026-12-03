from uuid import uuid4
import pytest
from django.db import IntegrityError, transaction
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile, BusinessMembership, BusinessReview

ADMIN = '/api/v1/businesses/admin/reviews/'
COMPANY = '/api/v1/businesses/me/reviews/'


@pytest.fixture
def profile(db):
    owner = User.objects.create_user(username='review-owner', role='gallery', is_phone_verified=True)
    return BusinessProfile.objects.create(owner=owner, kind='gallery', name='گالری آزمون', slug='review-gallery', verification_status='verified')


def path(profile):
    return f'/api/v1/businesses/{profile.slug}/reviews/'


def submit(client, profile, **values):
    return client.post(path(profile), {'rating': 4, 'text': 'پاسخ‌گویی مجموعه مناسب بود.', **values}, format='json')


def moderate(client, staff, review, target='review', status='approved', note=''):
    client.force_authenticate(staff)
    return client.patch(f'{ADMIN}{review.pk}/', {'target': target, 'status': status, 'note': note, 'version': review.version}, format='json')


@pytest.mark.django_db
def test_create_requires_verified_account_and_disallows_self_reviews(api_client, profile, buyer_user):
    assert api_client.get(path(profile)).data['summary'] == {'count': 0, 'average': None}
    assert submit(api_client, profile).status_code == 401
    api_client.force_authenticate(profile.owner)
    assert submit(api_client, profile).status_code == 403
    api_client.force_authenticate(buyer_user)
    buyer_user.is_phone_verified = False; buyer_user.save()
    assert submit(api_client, profile).status_code == 403
    buyer_user.is_phone_verified = True; buyer_user.save()
    membership = BusinessMembership.objects.create(business=profile, user=buyer_user)
    assert submit(api_client, profile).status_code == 403
    membership.status = 'disabled'; membership.save()
    assert submit(api_client, profile).status_code == 201


@pytest.mark.django_db
def test_moderation_public_summary_and_private_data(api_client, profile, buyer_user, staff_user):
    api_client.force_authenticate(buyer_user)
    response = submit(api_client, profile, status='approved', author=profile.owner.pk)
    assert response.status_code == 201 and response.data['status'] == 'pending'
    review = BusinessReview.objects.get()
    assert review.author_id == buyer_user.pk
    assert submit(api_client, profile).status_code == 409
    assert api_client.get(path(profile)).data['count'] == 0
    assert api_client.get(ADMIN).status_code == 403
    assert moderate(api_client, staff_user, review).status_code == 200
    api_client.force_authenticate(None)
    data = api_client.get(path(profile)).data
    assert data['summary'] == {'count': 1, 'average': 4.0}
    assert {'id', 'rating', 'text', 'author_name', 'created_at', 'updated_at', 'reply', 'replied_at'} == set(data['results'][0])
    assert buyer_user.phone_number not in str(data)
    review.refresh_from_db()
    assert moderate(api_client, staff_user, review, status='rejected', note='نیاز به توضیح دقیق‌تر').status_code == 200
    assert api_client.get(path(profile)).data['summary']['count'] == 0
    api_client.force_authenticate(buyer_user)
    assert api_client.get(path(profile)+'mine/').data['moderation_note'] == 'نیاز به توضیح دقیق‌تر'


@pytest.mark.django_db
def test_author_edit_delete_is_private_and_resets_moderation(api_client, profile, buyer_user, staff_user):
    review = BusinessReview.objects.create(business=profile, author=buyer_user, rating=5, text='متن اصلی منتشرشده', status='approved', reply='پاسخ قبلی مجموعه', reply_status='approved')
    api_client.force_authenticate(staff_user)
    assert api_client.get(path(profile)+'mine/').data is None
    assert api_client.put(path(profile)+'mine/', {'version': 1, 'rating': 1, 'text': 'دستکاری نظر دیگران'}, format='json').status_code == 404
    api_client.force_authenticate(buyer_user)
    result = api_client.put(path(profile)+'mine/', {'version': 1, 'rating': 3, 'text': 'متن اصلاح‌شده پس از مراجعه'}, format='json')
    assert result.status_code == 200 and result.data['status'] == 'pending'
    assert result.data['reply'] == ''
    assert api_client.get(path(profile)).data['count'] == 0
    assert api_client.delete(path(profile)+'mine/', {'version': 1}, format='json').status_code == 409
    assert api_client.delete(path(profile)+'mine/', {'version': result.data['version']}, format='json').status_code == 204
    assert not BusinessReview.objects.exists()


@pytest.mark.django_db
def test_reply_is_moderated_and_never_leaks_pending_content_to_customer(api_client, profile, buyer_user, staff_user):
    review = BusinessReview.objects.create(business=profile, author=buyer_user, rating=2, text='انتظار طولانی برای پاسخ', status='approved')
    api_client.force_authenticate(profile.owner)
    response = api_client.post(f'{COMPANY}{review.pk}/reply/', {'version': 1, 'text': 'پیگیری شد، با شما تماس می‌گیریم.'}, format='json')
    assert response.status_code == 200 and response.data['reply_status'] == 'pending'
    assert api_client.get(COMPANY).data['results'][0]['reply']
    assert 'moderation_note' not in api_client.get(COMPANY).data['results'][0]
    assert api_client.get(path(profile)).data['results'][0]['reply'] == ''
    api_client.force_authenticate(buyer_user)
    own = api_client.get(path(profile)+'mine/').data
    assert own['reply'] == '' and 'reply_note' not in own
    review.refresh_from_db()
    assert moderate(api_client, staff_user, review, target='reply').status_code == 200
    assert api_client.get(path(profile)).data['results'][0]['reply'].startswith('پیگیری شد')
    review.refresh_from_db()
    api_client.force_authenticate(profile.owner)
    assert api_client.delete(f'{COMPANY}{review.pk}/reply/', {'version': review.version}, format='json').status_code == 200
    assert api_client.get(path(profile)).data['results'][0]['reply'] == ''
    assert api_client.get(path(profile)).data['summary']['average'] == 2.0
    assert api_client.delete(path(profile)+'mine/', {'version': 1}, format='json').status_code == 404


@pytest.mark.django_db
def test_company_access_and_reply_permission_cannot_cross_business(api_client, profile, buyer_user, staff_user):
    review = BusinessReview.objects.create(business=profile, author=buyer_user, rating=3, text='نظر منتشرشده درباره مجموعه', status='approved')
    outsider = User.objects.create_user(username='other-review-owner', role='agency')
    BusinessProfile.objects.create(owner=outsider, kind='agency', name='دیگر', slug='other-review-agency', verification_status='verified')
    api_client.force_authenticate(outsider)
    assert api_client.get(COMPANY).data['count'] == 0
    assert api_client.post(f'{COMPANY}{review.pk}/reply/', {'version': 1, 'text': 'پاسخ دیگران'}, format='json').status_code == 404
    employee = User.objects.create_user(username='reply-manager', role='buyer')
    membership = BusinessMembership.objects.create(business=profile, user=employee, can_manage_listings=False)
    api_client.force_authenticate(employee)
    assert api_client.get(COMPANY).data['count'] == 1
    assert api_client.post(f'{COMPANY}{review.pk}/reply/', {'version': 1, 'text': 'پاسخ کارمند'}, format='json').status_code == 403
    membership.can_manage_listings = True; membership.save()
    assert api_client.post(f'{COMPANY}{review.pk}/reply/', {'version': 1, 'text': 'پاسخ مدیر آگهی'}, format='json').status_code == 200
    membership.status = 'disabled'; membership.save()
    assert api_client.get(COMPANY).status_code == 403


@pytest.mark.django_db
def test_stale_moderation_cannot_approve_new_text(api_client, profile, buyer_user, staff_user):
    review = BusinessReview.objects.create(business=profile, author=buyer_user, rating=4, text='متن اولیه در انتظار بررسی')
    api_client.force_authenticate(buyer_user)
    assert api_client.put(path(profile)+'mine/', {'version': 1, 'rating': 1, 'text': 'متن تازه برای بررسی دوباره'}, format='json').status_code == 200
    assert moderate(api_client, staff_user, review).status_code == 409
    review.refresh_from_db()
    assert moderate(api_client, staff_user, review, status='rejected').status_code == 400
    assert moderate(api_client, staff_user, review).status_code == 200
    review.refresh_from_db()
    assert moderate(api_client, staff_user, review, target='reply').status_code == 400


@pytest.mark.django_db
def test_invalid_rating_empty_text_database_range_and_unique_constraint(api_client, profile, buyer_user):
    api_client.force_authenticate(buyer_user)
    for rating, text in [(0, 'نظر کافی است'), (6, 'نظر کافی است'), (1, '  '), (2, 'x'*2001)]:
        assert submit(api_client, profile, rating=rating, text=text).status_code == 400
    with pytest.raises(IntegrityError), transaction.atomic():
        BusinessReview.objects.create(business=profile, author=buyer_user, rating=6, text='invalid')
    submit(api_client, profile)
    with pytest.raises(IntegrityError), transaction.atomic():
        BusinessReview.objects.create(business=profile, author=buyer_user, rating=4, text='duplicate')


@pytest.mark.django_db
def test_public_pagination_query_bound_and_aggregate_excludes_hidden(api_client, profile, buyer_user, django_assert_num_queries):
    BusinessReview.objects.create(business=profile, author=buyer_user, rating=2, text='نظر نخست', status='approved')
    with django_assert_num_queries(4):
        assert api_client.get(path(profile)).data['count'] == 1
    for index in range(24):
        author = User.objects.create_user(username=f'review-pagination-{index}')
        BusinessReview.objects.create(business=profile, author=author, rating=4, text='نظر منتشرشده', status='approved')
    with django_assert_num_queries(4):
        first = api_client.get(path(profile)).data
    second = api_client.get(path(profile), {'page': 2}).data
    third = api_client.get(path(profile), {'page': 3}).data
    assert len(first['results']) == len(second['results']) == 12 and len(third['results']) == 1
    assert len({row['id'] for result in [first, second, third] for row in result['results']}) == 25
    assert first['summary'] == {'count': 25, 'average': 3.9}
    buyer_user.is_active = False; buyer_user.save()
    assert api_client.get(path(profile)).data['summary'] == {'count': 24, 'average': 4.0}


@pytest.mark.django_db
def test_verification_and_later_affiliation_hide_public_review(api_client, profile, buyer_user):
    BusinessReview.objects.create(business=profile, author=buyer_user, rating=5, text='نظر پیش از عضویت', status='approved')
    BusinessMembership.objects.create(business=profile, user=buyer_user)
    assert api_client.get(path(profile)).data['summary']['count'] == 0
    profile.verification_status = 'suspended'; profile.save()
    assert api_client.get(path(profile)).status_code == 404
