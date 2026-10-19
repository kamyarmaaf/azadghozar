from django.contrib import admin
from .models import HomepageBanner, NewsletterSubscriber, OrganizationCase, SiteSettings

admin.site.register([HomepageBanner, NewsletterSubscriber, OrganizationCase, SiteSettings])
