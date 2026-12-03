"""Hosting-only HTTP adapters; never serve private documents or arbitrary paths."""
from pathlib import Path
from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.utils._os import safe_join
from django.views.decorators.http import require_safe


class MaintenanceMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if (settings.BASE_DIR / 'tmp' / 'hosting-maintenance').exists():
            response = HttpResponse('در حال به‌روزرسانی سایت هستیم؛ کمی بعد دوباره تلاش کنید.', status=503, content_type='text/plain; charset=utf-8')
            response['Retry-After'] = '60'
            response['Cache-Control'] = 'no-store'
            return response
        return self.get_response(request)


@require_safe
def public_media(request, path):
    try:
        root = Path(settings.MEDIA_ROOT).resolve()
        item = Path(safe_join(str(root), path)).resolve()
        if not item.is_relative_to(root) or not item.is_file() or any(part.startswith('.') for part in Path(path).parts):
            raise Http404
        response = FileResponse(item.open('rb'))
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "default-src 'none'; sandbox"
        response['Cache-Control'] = 'public, max-age=3600'
        return response
    except (OSError, ValueError):
        raise Http404
