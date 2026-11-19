"""Fixtures for browser-content-seo.mjs; refuses the development database."""
import os
from uuid import uuid4

from django.db import connection
from apps.accounts.models import User
from apps.content.models import Article, EducationalVideo

assert connection.settings_dict['NAME'] == 'karvo_test_db', 'Only the isolated browser test database is allowed'

if os.getenv('CONTENT_SEO_AUDIT_CLEANUP') == '1':
    count = 0
    for model, files in ((Article, ('cover_image', 'social_image')), (EducationalVideo, ('thumbnail', 'video', 'social_image'))):
        for item in model.objects.filter(slug__regex=r'^seo-browser-\d{13}$'):
            for name in files:
                file = getattr(item, name)
                if file:
                    file.delete(save=False)
            item.delete()
            count += 1
    print(f'Removed {count} isolated content SEO fixtures')
else:
    user, _ = User.objects.get_or_create(username='browser-seo-admin', defaults={
        'phone_number': '+98910' + str(uuid4().int % 10000000).zfill(7),
    })
    user.role = 'admin'
    user.is_staff = True
    user.is_active = True
    user.is_phone_verified = True
    user.first_name = 'آزمایش سئو'
    user.set_password('Browser-SEO-Fixture-2026!')
    user.save()
    print('Isolated content SEO admin ready')
