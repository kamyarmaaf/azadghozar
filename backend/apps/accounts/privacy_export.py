"""Explicit, owner-scoped data portability. Never serialize models wholesale.

Files are represented by their metadata, not public links or signed credentials.
Rows are streamed in small DB chunks; no export archive is stored on disk.
"""
import json
from pathlib import PurePosixPath

from django.apps import apps
from django.core.serializers.json import DjangoJSONEncoder


PROFILE_FIELDS = ('id', 'username', 'first_name', 'last_name', 'email', 'phone_number', 'is_phone_verified', 'role', 'date_joined', 'last_login', 'province', 'city', 'address', 'preferred_contact_method', 'business_name', 'business_phone', 'business_description', 'referral_code', 'referral_credit', 'referral_earnings', 'terms_accepted_at', 'profile_completed_at')

# model, ownership lookup, exported fields. New model fields are excluded by default.
DATASETS = {
    'listings': ('catalog.VehicleListing', 'owner_id', ('id', 'business_id', 'custom_title', 'brand_name', 'model_name', 'production_year', 'city', 'price', 'mileage', 'description', 'status', 'created_at', 'updated_at')),
    'listing_media_manifest': ('catalog.VehicleListingImage', 'listing__owner_id', ('id', 'listing_id', 'sort_order', 'file_size', 'mime_type', 'created_at')),
    'favorites': ('catalog.ListingFavorite', 'user_id', ('id', 'listing_id', 'created_at')),
    'sent_listing_messages': ('catalog.ListingMessage', 'sender_id', ('id', 'conversation_id', 'text', 'created_at', 'read_at')),
    'auction_bids': ('catalog.VehicleAuctionBid', 'bidder_id', ('id', 'auction_id', 'amount', 'created_at')),
    'free_listing_periods': ('catalog.FreeListingPeriod', 'user_id', ('id', 'starts_at', 'ends_at', 'listing_id', 'consumed')),
    'wallet': ('operations.Wallet', 'user_id', ('id', 'initial_credit', 'sandbox_credit')),
    'wallet_topups': ('operations.WalletTopUp', 'wallet__user_id', ('id', 'amount', 'status', 'created_at', 'finished_at')),
    'auction_deposits': ('operations.AuctionDeposit', 'wallet__user_id', ('id', 'auction_id', 'amount', 'created_at')),
    'notifications': ('operations.Notification', 'user_id', ('id', 'title', 'body', 'is_read', 'created_at')),
    'listing_alerts': ('operations.ListingAlert', 'user_id', ('id', 'name', 'enabled', 'brand_name', 'model_name', 'city', 'plate_type', 'min_price', 'max_price', 'min_year', 'max_mileage', 'created_at')),
    'listing_activity': ('operations.ListingActivity', 'user_id', ('id', 'listing_id', 'kind', 'created_at')),
    'complaints': ('operations.OrganizationCase', 'requester_id', ('id', 'listing_id', 'subject', 'description', 'response', 'status', 'created_at', 'updated_at')),
    'service_requests': ('service_requests.ServiceRequest', 'requester_id', ('id', 'public_id', 'listing_id', 'service_type', 'contact_name', 'contact_phone', 'vehicle_type', 'details', 'status', 'scheduled_for', 'expert_note', 'admin_note', 'created_at', 'updated_at')),
    'service_report_manifest': ('service_requests.ServiceReportAttachment', 'service_request__requester_id', ('id', 'service_request_id', 'original_name', 'content_type', 'size', 'created_at')),
    'visit_requests': ('service_requests.ListingVisitRequest', 'requester_id', ('id', 'public_id', 'listing_id', 'contact_name', 'contact_phone', 'scheduled_for', 'requester_note', 'owner_note', 'status', 'created_at')),
    'private_vehicles': ('smartvehicles.VehicleRecord', 'owner_id', ('id', 'brand', 'model', 'year', 'mileage', 'color', 'fuel', 'transmission', 'body_type', 'notes', 'created_at', 'updated_at')),
    'vehicle_services': ('smartvehicles.ServiceRecord', 'vehicle__owner_id', ('id', 'vehicle_id', 'title', 'performed_on', 'mileage', 'cost', 'notes', 'created_at')),
    'vehicle_document_manifest': ('smartvehicles.VehicleDocument', 'vehicle__owner_id', ('id', 'vehicle_id', 'title', 'original_name', 'content_type', 'size', 'created_at')),
    'vehicle_history': ('smartvehicles.VehicleHistory', 'vehicle__owner_id', ('id', 'vehicle_id', 'action', 'title', 'changes', 'created_at')),
    'business_profile': ('businesses.BusinessProfile', 'owner_id', ('id', 'kind', 'name', 'slug', 'phone', 'province', 'city', 'address', 'description', 'working_hours', 'website', 'license_number', 'national_id', 'postal_code', 'verification_status', 'created_at')),
    'team_memberships': ('businesses.BusinessMembership', 'user_id', ('id', 'business_id', 'role', 'status', 'can_manage_listings', 'can_manage_members', 'created_at')),
    'business_reviews': ('businesses.BusinessReview', 'author_id', ('id', 'business_id', 'rating', 'text', 'status', 'created_at')),
    'business_purchases': ('businesses.GalleryPurchase', 'user_id', ('id', 'amount', 'kind', 'created_at')),
    'business_plans': ('businesses.GalleryPlan', 'business__owner_id', ('id', 'business_id', 'tier', 'starts_at', 'ends_at', 'term_months', 'replaced_by_id')),
    'role_requests': ('accounts.RoleChangeRequest', 'user_id', ('id', 'from_role', 'to_role', 'reason', 'status', 'created_at', 'reviewed_at')),
    'points': ('accounts.ReferralPointEntry', 'user_id', ('id', 'reason', 'points', 'created_at')),
    'point_redemptions': ('accounts.PointRedemption', 'user_id', ('id', 'kind', 'cost', 'listing_id', 'created_at')),
    'support_conversations': ('content.SupportConversation', 'user_id', ('id', 'public_id', 'status', 'contact_name', 'contact_phone', 'created_at', 'closed_at')),
    'support_messages': ('content.SupportMessage', 'conversation__user_id', ('id', 'conversation_id', 'sender', 'text', 'created_at')),
    'privacy_requests': ('accounts.PrivacyRequest', 'user_id', ('id', 'kind', 'status', 'reason', 'reply', 'verified_at', 'downloaded_at', 'created_at', 'updated_at')),
}


def export_queries(user_id):
    # Construct/validate every queryset before HTTP headers are sent.
    return [(name, apps.get_model(model).objects.filter(**{lookup: user_id}).order_by('pk').values(*fields)) for name, (model, lookup, fields) in DATASETS.items()]


def encode(value):
    return json.dumps(value, ensure_ascii=False, cls=DjangoJSONEncoder, separators=(',', ':'))


def header_chunks(user, request_id, generated_at):
    yield '{"schema_version":1,"request_id":' + encode(request_id)
    yield ',"generated_at":' + encode(generated_at)
    yield ',"scope":' + encode('اطلاعات متنی حساب هنگام دریافت؛ پیام‌های ارسالی شما و گفتگوهای پشتیبانی خودتان. مشخصات فایل‌ها بدون محتوای باینری و بدون لینک عمومی؛ دریافت اصل مدارک از شناسنامه و گزارش خدمات با دسترسی فعلی حساب امکان‌پذیر است. داده‌های سایر کاربران، رمز، OTP، نشست و کلیدهای سرویس صادر نمی‌شوند.')
    yield ',"profile":' + encode({field: getattr(user, field) for field in PROFILE_FIELDS})
    yield ',"profile_file_manifest":' + encode([{'kind': name, 'name': PurePosixPath(getattr(user, name).name).name} for name in ('profile_photo', 'business_logo', 'business_cover') if getattr(user, name)])


def json_chunks(user, request_id, generated_at, queries):
    yield from header_chunks(user, request_id, generated_at)
    for name, queryset in queries:
        yield ',' + encode(name) + ':['
        first = True
        for row in queryset.iterator(chunk_size=200):
            yield ('' if first else ',') + encode(row)
            first = False
        yield ']'
    yield '}'


async def async_json_chunks(user, request_id, generated_at, queries):
    # ASGI must receive an async iterator, otherwise Django buffers a sync
    # stream into a list before sending it. Keep the same bounded DB chunks.
    for chunk in header_chunks(user, request_id, generated_at):
        yield chunk
    for name, queryset in queries:
        yield ',' + encode(name) + ':['
        first = True
        async for row in queryset.aiterator(chunk_size=200):
            yield ('' if first else ',') + encode(row)
            first = False
        yield ']'
    yield '}'
