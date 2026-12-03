import warnings

import pytest
from django.contrib import admin
from django.utils.deprecation import RemovedInDjango60Warning

from apps.catalog.admin import BrandAdminForm
from apps.content.admin import ArticleAdminForm, ContactPageAdmin, EducationalVideoAdminForm
from apps.businesses.admin import BusinessProfileAdmin
from apps.businesses.models import BusinessProfile
from apps.content.models import ContactPage


@pytest.mark.parametrize('form,name', [(BrandAdminForm, 'logo_url'), (ArticleAdminForm, 'canonical_url'), (EducationalVideoAdminForm, 'canonical_url')])
def test_explicit_admin_url_fields_assume_https_without_changing_explicit_http(form, name):
    field = form.base_fields[name]
    assert field.assume_scheme == 'https'
    assert field.clean('example.com/path') == 'https://example.com/path'
    assert field.clean('http://example.com/path') == 'http://example.com/path'


@pytest.mark.parametrize('admin_type,model,name', [(BusinessProfileAdmin, BusinessProfile, 'website'), (ContactPageAdmin, ContactPage, 'instagram_url'), (ContactPageAdmin, ContactPage, 'map_link')])
def test_generated_admin_url_fields_do_not_emit_the_django_6_warning(admin_type, model, name):
    with warnings.catch_warnings():
        warnings.simplefilter('error', RemovedInDjango60Warning)
        field = admin_type(model, admin.site).formfield_for_dbfield(model._meta.get_field(name), request=None)
    assert field.assume_scheme == 'https'
