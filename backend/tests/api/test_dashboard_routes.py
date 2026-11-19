import pytest
from django.urls import Resolver404, resolve


@pytest.mark.parametrize('path', [
    '/dashboard/buyer/complaints', '/dashboard/buyer/notifications/',
    '/dashboard/seller/listings', '/dashboard/gallery/subscription',
    '/dashboard/agency/team', '/dashboard/expert/settings',
    '/dashboard/admin/users', '/dashboard/smart-id/records',
    '/organization/cases',
])
def test_dashboard_section_direct_links_resolve_to_spa(path):
    assert resolve(path).url_name == 'frontend-spa'


def test_dashboard_sections_do_not_capture_nested_api_paths():
    with pytest.raises(Resolver404):
        resolve('/dashboard/admin/users/api/private')
