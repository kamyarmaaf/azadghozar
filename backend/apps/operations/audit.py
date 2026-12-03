"""Append-only, payload-free history of successful management requests."""
import hashlib
import re
from django.contrib.admin.models import LogEntry
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.urls import Resolver404, resolve
from .models import AdminAuditEvent

AREAS = {
    'users': 'کاربران و نقش‌ها', 'listings': 'آگهی‌ها', 'businesses': 'مجموعه‌ها',
    'reviews': 'نظرات مجموعه‌ها', 'services': 'خدمات و بازدیدها', 'content': 'مدیریت محتوا',
    'support': 'پشتیبانی', 'settings': 'تنظیمات و درگاه‌ها', 'auctions': 'مزایده‌ها',
    'newsletter': 'خبرنامه', 'broadcasts': 'اعلان همگانی', 'organization': 'پرونده‌ها و مجوزها', 'other': 'سایر موارد',
}
ACTIONS = {'create': 'ثبت', 'update': 'ویرایش', 'delete': 'حذف', 'approve': 'تأیید', 'reject': 'رد', 'send': 'ارسال / ادامه ارسال', 'close': 'بستن گفتگو', 'stop': 'توقف نمایش', 'requeue': 'بازگشت به بررسی', 'publish': 'انتشار مزایده', 'withdraw': 'توقف انتشار مزایده', 'archive': 'بایگانی پیش‌نویس'}


def actor_label(user):
    return user.get_full_name().strip()[:120] or f'مدیر {user.pk}'


def safe_id(value, area, known=True):
    if value is None:
        return ''
    value = str(value)
    if known and area != 'support' and re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', value):
        return value
    # Conversation identifiers can double as guest credentials. Never store them.
    return 'ref-' + hashlib.sha256(value.encode()).hexdigest()[:16]


def api_area(path):
    patterns = [
        (r'/api/v1/catalog/(?:brands|models|trims|body-types)/', 'content', 'کاتالوگ خودرو'),
        (r'/api/v1/auth/admin/users/', 'users', 'کاربر'),
        (r'/api/v1/auth/role-changes/[0-9]+/(?:approve|reject)/', 'users', 'درخواست نقش'),
        (r'/api/v1/catalog/listings/[0-9]+/(?:(?:approve|reject|stop|requeue)/)?$', 'listings', 'آگهی'),
        (r'/api/v1/auth/referrals/points/$', 'settings', 'قواعد امتیازها'),
        (r'/api/v1/catalog/auctions/admin/(?:$|[0-9]+/)', 'auctions', 'مزایده'),
        (r'/api/v1/businesses/admin/reviews/', 'reviews', 'نظر / پاسخ مجموعه'),
        (r'/api/v1/businesses/admin/', 'businesses', 'مجموعه / درخواست نمایندگی'),
        (r'/api/v1/service-requests/(?:admin/|visits/managed/)', 'services', 'درخواست خدمات / بازدید'),
        (r'/api/v1/content/admin/support/', 'support', 'گفتگوی پشتیبانی'),
        (r'/api/v1/operations/articles/', 'content', 'مقاله'),
        (r'/api/v1/operations/article-images/', 'content', 'تصویر مقاله'),
        (r'/api/v1/operations/videos/', 'content', 'ویدیو'),
        (r'/api/v1/operations/faqs/', 'content', 'سؤال متداول'),
        (r'/api/v1/operations/banners/', 'content', 'بنر / اسلایدر'),
        (r'/api/v1/operations/(?:settings/|wallet/gateways/)', 'settings', 'تنظیمات سامانه'),
        (r'/api/v1/operations/newsletter-campaigns/', 'newsletter', 'ارسال خبرنامه'),
        (r'/api/v1/operations/notification-broadcasts/', 'broadcasts', 'اعلان همگانی'),
        (r'/api/v1/operations/(?:organization|permits)/', 'organization', 'پرونده / مجوز'),
    ]
    for pattern, area, target in patterns:
        if re.match(pattern, path):
            return area, target
    return None


class AdminAuditMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == 'POST' and request.path_info.startswith('/admin/'):
            user = getattr(request, 'user', None)
            if user and user.is_authenticated and user.is_staff:
                # Django's bulk admin operations use bulk_create(LogEntry), which
                # does not emit post_save. Pick up those genuine source logs too.
                before = LogEntry.objects.filter(user_id=user.pk).order_by('-pk').values_list('pk', flat=True).first() or 0
                with transaction.atomic():
                    response = self.get_response(request)
                    if response.status_code >= 500:
                        transaction.set_rollback(True)
                    else:
                        import_logs(LogEntry.objects.filter(user_id=user.pk, pk__gt=before).select_related('user', 'content_type').order_by('pk'))
                    return response
        scope = api_area(request.path_info) if request.method in ('POST', 'PUT', 'PATCH', 'DELETE') else None
        if scope is None:
            return self.get_response(request)
        # A log insertion failure must roll back the managed write too.
        with transaction.atomic():
            response = self.get_response(request)
            if response.status_code >= 500:
                transaction.set_rollback(True)
                return response
            user = getattr(request, 'user', None)
            if not (200 <= response.status_code < 300 and user and user.is_authenticated and user.is_staff):
                return response
            try:
                match = request.resolver_match or resolve(request.path_info)
            except Resolver404:
                return response
            target_id = next((match.kwargs[key] for key in ('pk', 'request_id', 'member_id') if key in match.kwargs), None)
            data = getattr(response, 'data', None)
            if target_id is None and isinstance(data, dict):
                candidate = data.get('id')
                if isinstance(candidate, (str, int)) and not isinstance(candidate, bool):
                    target_id = candidate
            area, target_type = scope
            action = {'POST': 'create', 'PUT': 'update', 'PATCH': 'update', 'DELETE': 'delete'}[request.method]
            for segment, name in [('approve', 'approve'), ('reject', 'reject'), ('resume', 'send'), ('send', 'send'), ('close', 'close'), ('stop', 'stop'), ('requeue', 'requeue'), ('publish', 'publish'), ('withdraw', 'withdraw'), ('archive', 'archive')]:
                if request.path_info.rstrip('/').endswith('/' + segment):
                    action = name
            AdminAuditEvent.objects.create(actor=user, actor_label=actor_label(user), area=area,
                action=action, target_type=target_type, target_id=safe_id(target_id, area),
                source='api', method=request.method, http_status=response.status_code)
            return response


MODEL_AREAS = {
    'user': ('users', 'کاربر'), 'rolechangerequest': ('users', 'درخواست نقش'),
    'vehiclelisting': ('listings', 'آگهی'), 'vehiclelistingimage': ('listings', 'تصویر آگهی'),
    'vehicleauction': ('auctions', 'مزایده'), 'auctionresult': ('auctions', 'نتیجه مزایده'),
    'businessprofile': ('businesses', 'مجموعه'), 'businessmembership': ('businesses', 'عضو مجموعه'),
    'businesssubscription': ('businesses', 'درخواست نمایندگی'), 'businessreview': ('reviews', 'نظر مجموعه'),
    'servicerequest': ('services', 'درخواست خدمات'), 'listingvisitrequest': ('services', 'درخواست بازدید'),
    'article': ('content', 'مقاله'), 'educationalvideo': ('content', 'ویدیو'),
    'homepagebanner': ('content', 'بنر'), 'frequentlyaskedquestion': ('content', 'سؤال متداول'),
    'sitesettings': ('settings', 'تنظیمات سامانه'), 'paymentgateway': ('settings', 'درگاه'),
}


def log_values(entry):
    if not entry.user_id:
        return None
    model = entry.content_type.model if entry.content_type_id else ''
    area, label = MODEL_AREAS.get(model, ('other', 'مورد مدیریتی'))
    return {
        'actor_id': entry.user_id, 'actor_label': actor_label(entry.user), 'area': area,
        'target_type': label, 'target_id': safe_id(entry.object_id, area, model in MODEL_AREAS),
        'action': {1: 'create', 2: 'update', 3: 'delete'}.get(entry.action_flag, 'update'),
        'source': 'django_admin', 'created_at': entry.action_time,
    }


def import_log(entry, using='default'):
    values = log_values(entry)
    return AdminAuditEvent.objects.using(using).get_or_create(legacy_log_id=entry.pk, defaults=values) if values else None


def import_logs(queryset, using='default'):
    batch = []
    count = 0
    for entry in queryset.iterator(chunk_size=500):
        values = log_values(entry)
        if values:
            batch.append(AdminAuditEvent(legacy_log_id=entry.pk, **values)); count += 1
        if len(batch) == 500:
            AdminAuditEvent.objects.using(using).bulk_create(batch, batch_size=500, ignore_conflicts=True); batch.clear()
    if batch:
        AdminAuditEvent.objects.using(using).bulk_create(batch, batch_size=500, ignore_conflicts=True)
    return count


@receiver(post_save, sender=LogEntry)
def record_django_admin_action(sender, instance, created, raw=False, using='default', **kwargs):
    if created and not raw:
        import_log(instance, using)
