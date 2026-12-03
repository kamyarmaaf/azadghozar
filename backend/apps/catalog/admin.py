from django import forms
from django.contrib import admin, messages
from django.contrib.admin.utils import unquote
from django.core.files.uploadedfile import UploadedFile
from django.http import HttpResponseRedirect
from django.utils import timezone
from rest_framework.exceptions import APIException

from apps.image_processing import InvalidImageUpload, compress_uploaded_image
from apps.catalog.auction_listing_lock import FROZEN_LISTING_FIELDS, listing_has_bids
from apps.catalog.auction_management import save_from_django
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.publication import (
    approve_listing, approval_error_message, publication_deadline, validate_listing_approval,
)

from apps.catalog.models import (
    Brand,
    BodyType,
    ListingFavorite,
    VehicleAuction,
    VehicleAuctionBid,
    VehicleListing,
    VehicleListingImage,
    VehicleModel,
    VehicleTrim,
)


class VehicleAuctionForm(forms.ModelForm):
    class Meta:
        model = VehicleAuction
        fields = '__all__'

    def clean(self):
        data = super().clean()
        listing = data.get('listing') or (self.instance.listing if self.instance.pk else None)
        if data.get('published') and listing and listing.status != VehicleListing.Status.ACTIVE:
            self.add_error('published', 'فقط مزایدهٔ آگهی فعال قابل انتشار است.')
        if self.instance.pk and not self.instance.published and self.instance.bid_count and data.get('published'):
            self.add_error('published', 'مزایده‌ای که پس از دریافت پیشنهاد لغو شده، دوباره قابل انتشار نیست.')
        if self.instance.pk and self.instance.ends_at <= timezone.now() and data.get('published') != self.instance.published:
            self.add_error('published', 'وضعیت انتشار مزایدهٔ پایان‌یافته قابل تغییر نیست.')
        return data


@admin.register(VehicleAuction)
class VehicleAuctionAdmin(admin.ModelAdmin):
    form = VehicleAuctionForm
    autocomplete_fields = ('listing',)
    list_display = ('id', 'listing', 'published', 'starts_at', 'ends_at', 'bid_count')
    list_filter = ('published',)
    readonly_fields = ('highest_bid', 'bid_count', 'created_by', 'creation_request_id', 'creation_fingerprint', 'first_published_at')

    def changeform_view(self, request, object_id=None, form_url='', extra_context=None):
        try:
            return super().changeform_view(request, object_id, form_url, extra_context)
        except APIException as error:
            if request.method != 'POST':
                raise
            self.message_user(request, approval_error_message(error), level=messages.ERROR)
            return HttpResponseRedirect(request.path)

    def get_queryset(self, request):
        return super().get_queryset(request)

    def get_readonly_fields(self, request, obj=None):
        if obj:
            fields = (*self.readonly_fields, 'listing', 'start_price', 'min_increment', 'starts_at', 'ends_at')
            if obj.starts_at <= timezone.now() or obj.bid_count:
                return (*fields, 'deposit_amount')
            return fields
        return self.readonly_fields

    def save_model(self, request, obj, form, change):
        save_from_django(obj, request.user, change=change, changed_fields=form.changed_data)

    def has_delete_permission(self, request, obj=None):
        return super().has_delete_permission(request, obj) and (obj is None or not obj.bids.exists())


@admin.register(VehicleAuctionBid)
class VehicleAuctionBidAdmin(admin.ModelAdmin):
    list_display = ('id', 'auction', 'bidder', 'amount', 'created_at')

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(BodyType)
class BodyTypeAdmin(admin.ModelAdmin):
    list_display = ("name", "is_active", "sort_order")
    list_filter = ("is_active",)
    search_fields = ("name",)
    ordering = ("sort_order", "id")


class BrandAdminForm(forms.ModelForm):
    logo_url = Brand._meta.get_field('logo_url').formfield(assume_scheme='https')
    class Meta:
        model = Brand
        fields = "__all__"

    def clean_logo(self):
        upload = self.cleaned_data.get("logo")
        if not isinstance(upload, UploadedFile):
            return upload
        try:
            return compress_uploaded_image(
                upload,
                max_input_bytes=5 * 1024 * 1024,
                target_bytes=300 * 1024,
                max_dimension=800,
                preserve_transparency=True,
            )
        except InvalidImageUpload as exc:
            raise forms.ValidationError(str(exc)) from exc

    def clean_banner(self):
        upload = self.cleaned_data.get("banner")
        if not isinstance(upload, UploadedFile):
            return upload
        try:
            return compress_uploaded_image(
                upload,
                max_input_bytes=10 * 1024 * 1024,
                target_bytes=900 * 1024,
                max_dimension=2400,
            )
        except InvalidImageUpload as exc:
            raise forms.ValidationError(str(exc)) from exc


@admin.register(Brand)
class BrandAdmin(admin.ModelAdmin):
    form = BrandAdminForm
    list_display = ("name", "name_fa", "country", "is_active", "sort_order")
    list_filter = ("is_active", "country")
    search_fields = ("name", "name_fa", "slug")
    ordering = ("sort_order", "name")
    prepopulated_fields = {"slug": ("name",)}
    exclude = ("logo_url",)


@admin.register(VehicleModel)
class VehicleModelAdmin(admin.ModelAdmin):
    list_display = ("name", "brand", "body_type", "is_active", "sort_order")
    list_filter = ("is_active", "body_type", "brand")
    search_fields = ("name", "name_fa", "slug", "brand__name")
    autocomplete_fields = ("brand",)
    ordering = ("brand__name", "sort_order", "name")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(VehicleTrim)
class VehicleTrimAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "vehicle_model",
        "production_start_year",
        "production_end_year",
        "transmission",
        "fuel_type",
        "is_active",
    )
    list_filter = (
        "is_active",
        "transmission",
        "fuel_type",
        "drivetrain",
    )
    search_fields = (
        "name",
        "name_fa",
        "slug",
        "vehicle_model__name",
        "vehicle_model__brand__name",
    )
    autocomplete_fields = ("vehicle_model",)
    ordering = ("vehicle_model__brand__name", "vehicle_model__name", "name")
    prepopulated_fields = {"slug": ("name",)}


class VehicleListingImageAdminForm(forms.ModelForm):
    class Meta:
        model = VehicleListingImage
        fields = "__all__"

    def clean_file(self):
        upload = self.cleaned_data.get("file")
        if not isinstance(upload, UploadedFile):
            return upload
        try:
            compressed = compress_uploaded_image(
                upload,
                max_input_bytes=1536 * 1024,
                target_bytes=1024 * 1024,
                max_dimension=1920,
            )
        except InvalidImageUpload as exc:
            raise forms.ValidationError(str(exc)) from exc
        self.instance.file_size = compressed.size
        self.instance.mime_type = "image/webp"
        return compressed


def auction_locked_for_admin(request, obj):
    if obj is None:
        return False
    cache = getattr(request, '_auction_listing_locks', None)
    if cache is None:
        cache = request._auction_listing_locks = {}
    if obj.pk not in cache:
        cache[obj.pk] = listing_has_bids(obj.pk)
    return cache[obj.pk]


class VehicleListingAdminForm(forms.ModelForm):
    approval_campaign = forms.ChoiceField(
        label='نوع انتشار هنگام تأیید', required=False,
        choices=(('', 'خودکار، مطابق پنل سایت'), ('regular', 'عادی'), ('instant', 'فروش فوری'), ('special', 'فروش ویژه')),
        help_text='تنها هنگام تبدیل وضعیت «در انتظار بررسی» به «فعال» اعمال می‌شود.',
    )

    class Meta:
        model = VehicleListing
        fields = '__all__'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.original_status = self.instance.status if self.instance.pk else None

    def clean(self):
        data = super().clean()
        if data.get('status') != VehicleListing.Status.ACTIVE:
            return data
        if not self.instance.pk:
            raise forms.ValidationError('آگهی جدید را ابتدا در وضعیت در انتظار بررسی ذخیره کنید؛ سپس آن را تأیید کنید.')
        if self.original_status == VehicleListing.Status.ACTIVE:
            now = timezone.now()
            published = min(self.instance.published_at or now, now)
            if publication_deadline(self.instance.expires_at, published) <= now:
                raise forms.ValidationError('مهلت نمایش این آگهی تمام شده است؛ فعال‌ماندن یا تمدید دستی آن مجاز نیست.')
        else:
            try:
                validate_listing_approval(self.instance.pk, data.get('approval_campaign') or None)
            except APIException as error:
                raise forms.ValidationError(approval_error_message(error)) from error
        return data


class VehicleListingImageInline(admin.TabularInline):
    model = VehicleListingImage
    form = VehicleListingImageAdminForm
    extra = 0
    readonly_fields = ("file_size", "mime_type", "created_at")

    def has_add_permission(self, request, obj=None):
        return not auction_locked_for_admin(request, obj) and super().has_add_permission(request, obj)

    def has_change_permission(self, request, obj=None):
        return not auction_locked_for_admin(request, obj) and super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        return not auction_locked_for_admin(request, obj) and super().has_delete_permission(request, obj)


@admin.register(VehicleListing)
class VehicleListingAdmin(admin.ModelAdmin):
    form = VehicleListingAdminForm

    def changeform_view(self, request, object_id=None, form_url='', extra_context=None):
        try:
            return super().changeform_view(request, object_id, form_url, extra_context)
        except APIException as error:
            # super() rolls back the complete change-form transaction first.
            # Entitlement can expire between form validation and the final save.
            if request.method != 'POST':
                raise
            self.message_user(request, approval_error_message(error), level=messages.ERROR)
            return HttpResponseRedirect(request.path)

    def get_queryset(self, request):
        queryset = super().get_queryset(request)
        match = getattr(request, 'resolver_match', None)
        if request.method == 'POST' and match and match.url_name == 'catalog_vehiclelisting_change':
            # Keep quota and first-bid protection in the same lock order as
            # the API. The admin change form holds these through validation.
            try:
                listing_id = int(unquote(match.kwargs.get('object_id', '')))
            except (ValueError, TypeError):
                return queryset.none()
            reference = queryset.filter(pk=listing_id).values('owner_id', 'business_id').first()
            if reference:
                User.objects.select_for_update().get(pk=reference['owner_id'])
                if reference['business_id']:
                    BusinessProfile.objects.select_for_update().get(pk=reference['business_id'])
            return queryset.select_for_update(of=('self',))
        return queryset

    def get_readonly_fields(self, request, obj=None):
        fields = self.readonly_fields + (('owner', 'business') if obj else ())
        if auction_locked_for_admin(request, obj):
            fields += FROZEN_LISTING_FIELDS
        return tuple(dict.fromkeys(fields))

    list_display = (
        "id",
        "brand_name",
        "model_name",
        "owner",
        "business",
        "city",
        "price",
        "status",
        "campaign_label",
        "view_count",
        "created_at",
    )
    list_display_links = ("id", "brand_name", "model_name")
    # Activation must use the validated change form or the approval actions.
    list_editable = ()
    list_filter = (
        "status",
        "plate_type",
        "province",
        "is_instant_sale",
        "is_special_sale",
        "is_inspected",
        "created_at",
    )
    search_fields = (
        "brand_name",
        "model_name",
        "trim_name",
        "owner__phone_number",
        "contact_number",
    )
    readonly_fields = (
        'view_count', 'created_at', 'updated_at', 'published_at', 'expires_at',
        'boosted_at', 'pinned_until', 'is_instant_sale', 'is_special_sale',
    )
    autocomplete_fields = ("owner", "business")
    inlines = (VehicleListingImageInline,)
    list_select_related = ("owner", "business")
    date_hierarchy = "created_at"
    actions = (
        "approve_selected",
        "publish_as_instant",
        "publish_as_special",
        "mark_pending",
        "mark_sold",
    )

    @admin.display(description="نوع فروش")
    def campaign_label(self, obj) -> str:
        if obj.is_instant_sale:
            return "فروش فوری"
        if obj.is_special_sale:
            return "فروش ویژه"
        return "عادی"

    def save_model(self, request, obj, form, change) -> None:
        if obj.status == VehicleListing.Status.ACTIVE:
            if change and form.original_status != VehicleListing.Status.ACTIVE:
                # Save the edited car as pending first. Only the shared service
                # may publish it and consume its reserved/free/paid/point quota.
                obj.status = form.original_status
                super().save_model(request, obj, form, change)
                approved = approve_listing(obj.pk, form.cleaned_data.get('approval_campaign') or None)
                for field in ('status', 'published_at', 'expires_at', 'rejection_reason', 'is_instant_sale', 'is_special_sale', 'updated_at'):
                    setattr(obj, field, getattr(approved, field))
                return
            now = timezone.now()
            obj.published_at = min(obj.published_at or now, now)
            obj.expires_at = publication_deadline(obj.expires_at, obj.published_at)
            obj.rejection_reason = ""
        elif obj.status in {
            VehicleListing.Status.PENDING,
            VehicleListing.Status.REJECTED,
        }:
            obj.published_at = None
        super().save_model(request, obj, form, change)

    @admin.action(description="تایید و انتشار آگهی‌های انتخاب‌شده")
    def approve_selected(self, request, queryset) -> None:
        self._approve_selected(request, queryset, None)

    def _approve_selected(self, request, queryset, campaign):
        approved = failed = 0
        errors = []
        for listing_id in queryset.order_by('owner_id', 'pk').values_list('pk', flat=True).iterator(chunk_size=100):
            try:
                listing = approve_listing(listing_id, campaign)
            except APIException as error:
                failed += 1
                if len(errors) < 5:
                    errors.append(f'آگهی {listing_id}: {approval_error_message(error)}')
            else:
                approved += 1
                self.log_change(request, listing, 'تأیید آگهی با کنترل سهمیه و مهلت نمایش')
        if approved:
            self.message_user(request, f'{approved} آگهی تأیید شد؛ سهمیه ثبت و مهلت نمایش محاسبه شد.')
        if failed:
            self.message_user(request, f'{failed} آگهی تأیید نشد. ' + ' | '.join(errors), level=messages.WARNING)

    @admin.action(description="انتشار آگهی‌های انتخاب‌شده به‌عنوان فروش فوری")
    def publish_as_instant(self, request, queryset) -> None:
        self._approve_selected(request, queryset, 'instant')

    @admin.action(description="انتشار آگهی‌های انتخاب‌شده به‌عنوان فروش ویژه")
    def publish_as_special(self, request, queryset) -> None:
        self._approve_selected(request, queryset, 'special')

    @admin.action(description="بازگرداندن آگهی‌های انتخاب‌شده به صف بررسی")
    def mark_pending(self, request, queryset) -> None:
        updated = queryset.update(
            status=VehicleListing.Status.PENDING,
            rejection_reason="",
            published_at=None,
            updated_at=timezone.now(),
        )
        self.message_user(request, f"{updated} آگهی در انتظار بررسی قرار گرفت.")

    @admin.action(description="علامت‌گذاری آگهی‌های انتخاب‌شده به‌عنوان فروخته‌شده")
    def mark_sold(self, request, queryset) -> None:
        updated = queryset.update(
            status=VehicleListing.Status.SOLD,
            updated_at=timezone.now(),
        )
        self.message_user(request, f"{updated} آگهی فروخته‌شده ثبت شد.")


@admin.register(ListingFavorite)
class ListingFavoriteAdmin(admin.ModelAdmin):
    list_display = ("user", "listing", "created_at")
    search_fields = (
        "user__phone_number",
        "listing__brand_name",
        "listing__model_name",
    )
    autocomplete_fields = ("user", "listing")
    list_select_related = ("user", "listing")
    readonly_fields = ("created_at", "updated_at")
