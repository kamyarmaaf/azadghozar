import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.accounts.models import User
from apps.operations.models import Notification, OrganizationCase

pytestmark = pytest.mark.django_db
BASE = '/api/v1/operations/'


@pytest.fixture
def cases(api_client, settings):
    settings.CELERY_ENABLED = False
    admin = User.objects.create(username='case-admin', role='admin', is_staff=True)
    applicant = User.objects.create(username='case-ali', first_name='علی', last_name='محمدی', phone_number='+989120001234')
    other = User.objects.create(username='case-sara', first_name='سارا', last_name='احمدی', phone_number='+989350001234')
    own = OrganizationCase.objects.create(requester=applicant, subject='تأخیر تحویل خودرو', description='شرح خصوصی علی')
    closed = OrganizationCase.objects.create(requester=applicant, subject='مغایرت قیمت خودرو', description='شرح بسته', status='resolved', response='پاسخ قبلی')
    hidden = OrganizationCase.objects.create(requester=other, subject='تأخیر تحویل مدارک', description='شرح خصوصی سارا', status='reviewing')
    api_client.force_authenticate(admin)
    return api_client, admin, applicant, other, own, closed, hidden


def ids(response):
    assert response.status_code == 200, response.data
    return [row['id'] for row in response.data['results']]


@pytest.mark.parametrize('role,staff', [('admin', True), ('org', False), ('free_zone_supervisor', False)])
def test_reviewers_combine_subject_applicant_and_status(cases, role, staff):
    api, admin, applicant, _, own, closed, hidden = cases
    admin.role = role; admin.is_staff = staff; admin.save(update_fields=['role', 'is_staff'])
    result = api.get(BASE + 'organization/', {'q': 'تأخیر تحویل', 'requester': 'علی محمدی', 'status': 'new'})
    assert ids(result) == [own.pk] and result.data['count'] == 1
    assert result.data['results'][0]['requester_id'] == applicant.pk
    assert result['Cache-Control'] == 'private, no-store'
    assert ids(api.get(BASE + 'organization/', {'status': 'resolved'})) == [closed.pk]
    assert ids(api.get(BASE + 'organization/', {'q': 'مدارک'})) == [hidden.pk]


@pytest.mark.parametrize('search', ['علی محمدی', 'CASE-ALI', '۰۹۱۲۰۰۰۱۲۳۴', '+989120001234', '00989120001234'])
def test_applicant_search_accepts_full_name_username_and_phone(cases, search):
    api, _, applicant, _, own, closed, _ = cases
    assert ids(api.get(BASE + 'organization/', {'requester': search})) == [closed.pk, own.pk]


def test_persian_case_and_applicant_ids_and_punctuation_are_safe(cases):
    api, _, applicant, _, own, _, _ = cases
    persian = lambda value: str(value).translate(str.maketrans('0123456789', '۰۱۲۳۴۵۶۷۸۹'))
    assert ids(api.get(BASE + 'organization/', {'q': persian(own.pk), 'requester': persian(applicant.pk)})) == [own.pk]
    assert ids(api.get(BASE + 'organization/', {'requester': '+'})) == []
    assert ids(api.get(BASE + 'organization/', {'requester': '---'})) == []
    assert ids(api.get(BASE + 'organization/', {'requester': str(10**50)})) == []


def test_private_lists_cannot_broaden_the_owner_scope_with_filters(cases):
    api, admin, applicant, other, own, closed, hidden = cases
    api.force_authenticate(applicant)
    result = api.get(BASE + 'cases/', {'requester': other.pk, 'user_id': other.pk, 'q': 'تأخیر', 'status': 'new'})
    assert ids(result) == [own.pk] and 'requester_id' not in result.data['results'][0]
    assert result['Cache-Control'] == 'private, no-store'
    assert ids(api.get(BASE + 'cases/', {'q': hidden.subject})) == []
    assert ids(api.get(BASE + 'cases/', {'status': 'resolved'})) == [closed.pk]
    api.force_authenticate(admin)
    assert ids(api.get(BASE + 'cases/')) == []


@pytest.mark.parametrize('params', [{'status': 'unknown'}, {'q': 'x' * 101}, {'requester': 'x' * 101}, {'q': 'a ' * 9}, {'requester': 'a ' * 9}])
def test_invalid_filters_are_explicit_errors(cases, params):
    api, *_ = cases
    result = api.get(BASE + 'organization/', params)
    assert result.status_code == 400
    assert next(iter(params)) in result.data


def test_server_filters_before_pagination_and_does_not_query_requesters_per_row(cases):
    api, _, applicant, *_ = cases
    created = OrganizationCase.objects.bulk_create([OrganizationCase(requester=applicant, subject=f'صف آزمون {index}', description='شرح', status='reviewing') for index in range(45)])
    filters = {'q': 'صف آزمون', 'status': 'reviewing', 'requester': applicant.pk, 'page_size': 10000}
    with CaptureQueriesContext(connection) as queries:
        first = api.get(BASE + 'organization/', filters)
    assert len(queries) <= 2
    assert len(ids(first)) == 20 and first.data['count'] == 45 and first.data['next']
    second = api.get(BASE + 'organization/', {**filters, 'page': 2})
    assert len(ids(second)) == 20 and set(ids(first)).isdisjoint(ids(second))
    last = api.get(BASE + 'organization/', {**filters, 'page': 3})
    assert len(ids(last)) == 5 and last.data['next'] is None and last.data['previous']
    assert set(ids(first) + ids(second) + ids(last)) == {item.pk for item in created}


def test_filter_query_does_not_break_review_or_its_notification(cases):
    api, _, applicant, _, own, *_ = cases
    response = api.patch(BASE + f'organization/{own.pk}/?status=resolved&q=no-match', {'status': 'resolved', 'response': 'نتیجه واقعی رسیدگی'}, format='json')
    assert response.status_code == 200
    assert ids(api.get(BASE + 'organization/', {'status': 'new'})) == []
    assert own.pk in ids(api.get(BASE + 'organization/', {'status': 'resolved'}))
    assert Notification.objects.filter(user=applicant, body='نتیجه واقعی رسیدگی').count() == 1
    api.force_authenticate(applicant)
    row = api.get(BASE + 'cases/', {'q': own.pk}).data['results'][0]
    assert row['response'] == 'نتیجه واقعی رسیدگی' and row['status'] == 'resolved'


def test_filtering_keeps_reviewer_permissions(cases):
    api, _, applicant, *_ = cases
    api.force_authenticate(applicant)
    assert api.get(BASE + 'organization/', {'requester': applicant.pk}).status_code == 403
    api.force_authenticate(None)
    assert api.get(BASE + 'organization/', {'q': 'خودرو'}).status_code == 401
    assert api.get(BASE + 'cases/', {'status': 'new'}).status_code == 401
