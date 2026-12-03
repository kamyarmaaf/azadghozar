from rest_framework.pagination import CursorPagination, PageNumberPagination


class PinnedListingSequence:
    """Combine two indexed slices instead of sorting every listing by a clock expression."""
    ordered = True

    def __init__(self, queryset):
        from django.utils import timezone
        self.queryset = queryset
        self.pin_filter = {'status': 'active', 'pinned_until__gt': timezone.now()}

    def count(self):
        return self.queryset.count()

    def __getitem__(self, page_slice):
        start, end = page_slice.start or 0, page_slice.stop
        pins = self.queryset.filter(**self.pin_filter).order_by('-pinned_until', '-id')
        count = pins.count()
        items = list(pins[start:min(end, count)]) if start < count else []
        if end > count:
            items += list(self.queryset.exclude(**self.pin_filter)[max(0, start-count):end-count])
        return items


class CatalogPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 100

    def paginate_queryset(self, queryset, request, view=None):
        if (getattr(getattr(queryset, 'model', None), '__name__', '') == 'VehicleListing'
                and getattr(view, 'action', None) == 'list' and request.query_params.get('mine') != 'true'
                and request.query_params.get('ordering', 'newest') == 'newest'):
            queryset = PinnedListingSequence(queryset)
        return super().paginate_queryset(queryset, request, view)


class FavoritePagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = 'page_size'
    max_page_size = 24


class ComparisonCandidatePagination(CursorPagination):
    """Fast pagination for a listing stream that may contain millions of rows."""

    page_size = 16
    page_size_query_param = "page_size"
    max_page_size = 24
    ordering = ("-created_at", "-id")


class AdminPendingListingPagination(CursorPagination):
    """Bounded, count-free moderation queue for a large pending table."""

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50
    ordering = ("-created_at", "-id")


class AdminManagedListingPagination(AdminPendingListingPagination):
    def get_ordering(self, request, queryset, view):
        return ('created_at', 'id') if request.query_params.get('ordering') == 'oldest' else self.ordering
