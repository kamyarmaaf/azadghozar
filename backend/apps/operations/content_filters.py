"""Private CMS list queries; detail and mutation serializers remain complete."""
from django.db.models import Q
from rest_framework import serializers
from django.utils import timezone
from apps.content.publication import public_content_q

SEARCH_FIELDS = {
    'articles': ('title', 'slug', 'author'),
    'videos': ('title', 'slug', 'author'),
    'faqs': ('question', 'answer'),
    'banners': ('title', 'target_path', 'image_alt'),
}
DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')


class ContentFilters(serializers.Serializer):
    q = serializers.CharField(max_length=100, required=False, allow_blank=True)
    category = serializers.CharField(max_length=32, required=False, allow_blank=True)
    publication = serializers.ChoiceField(choices=['published', 'draft', 'scheduled', 'archived'], required=False, allow_blank=True)
    indexing = serializers.ChoiceField(choices=['index', 'noindex'], required=False, allow_blank=True)
    media = serializers.ChoiceField(choices=['image', 'video', 'empty'], required=False, allow_blank=True)
    ordering = serializers.ChoiceField(choices=['newest', 'oldest', 'display'], required=False, allow_blank=True)

    def validate_q(self, value):
        if len(value.split()) > 8:
            raise serializers.ValidationError('برای جست‌وجو حداکثر ۸ واژه وارد کنید.')
        return value


def filter_content(queryset, params, kind):
    form = ContentFilters(data=params)
    form.is_valid(raise_exception=True)
    data = form.validated_data
    category = data.get('category')
    if category:
        choices = [] if kind == 'banners' else queryset.model._meta.get_field('category').flatchoices
        if category not in dict(choices):
            raise serializers.ValidationError({'category': 'دسته‌بندی این بخش معتبر نیست.'})
        queryset = queryset.filter(category=category)
    if data.get('publication'):
        publication = data['publication']
        if publication == 'archived':
            queryset = queryset.filter(is_archived=True)
        elif publication == 'scheduled':
            queryset = queryset.filter(is_archived=False, is_published=True, published_at__gt=timezone.now())
        elif publication == 'published':
            queryset = queryset.filter(public_content_q())
        else:
            queryset = queryset.filter(is_archived=False).filter(Q(is_published=False) | Q(published_at__isnull=True))
    if data.get('indexing'):
        if kind not in ('articles', 'videos'):
            raise serializers.ValidationError({'indexing': 'این فیلتر فقط برای مقاله و ویدیو مجاز است.'})
        queryset = queryset.filter(robots_noindex=data['indexing'] == 'noindex')
    if data.get('media'):
        if kind != 'banners':
            raise serializers.ValidationError({'media': 'فیلتر رسانه فقط برای بنر مجاز است.'})
        if data['media'] == 'empty':
            queryset = queryset.filter(image='', video='')
        else:
            queryset = queryset.exclude(**{data['media']: ''})
    query = data.get('q', '').translate(DIGITS)
    if query.isascii() and query.isdigit() and len(query) <= 18:
        queryset = queryset.filter(pk=int(query))
        query = ''
    for word in query.split():
        match = Q()
        for field in SEARCH_FIELDS[kind]:
            match |= Q(**{field + '__icontains': word})
        if word.isascii() and word.isdigit() and len(word) <= 18:
            match |= Q(pk=int(word))
        queryset = queryset.filter(match)
    ordering = data.get('ordering') or ('display' if kind == 'banners' else 'newest')
    fields = {'newest': ('-pk',), 'oldest': ('pk',), 'display': queryset.model._meta.ordering}[ordering]
    return queryset.order_by(*fields)
