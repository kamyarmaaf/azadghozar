"""One publication boundary for the CMS, public pages, SEO and discovery."""
from django.db.models import Q
from django.utils import timezone

PUBLICATION_CHOICES = (
    ('draft', 'پیش‌نویس'), ('published', 'منتشرشده'),
    ('scheduled', 'زمان‌بندی‌شده'), ('archived', 'بایگانی‌شده'),
)


def public_content_q(at=None):
    return Q(is_published=True, is_archived=False, published_at__lte=at or timezone.now())


def publication_state(item, at=None):
    if item.is_archived:
        return 'archived'
    if not item.is_published or item.published_at is None:
        return 'draft'
    return 'scheduled' if item.published_at > (at or timezone.now()) else 'published'
