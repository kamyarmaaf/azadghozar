from django import forms
from django.contrib import admin
from django.core.files.uploadedfile import UploadedFile
from django.utils import timezone

from apps.image_processing import InvalidImageUpload, compress_uploaded_image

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
    readonly_fields = ('highest_bid', 'bid_count')

    def get_queryset(self, request):
        queryset = super().get_queryset(request)
        match = request.resolver_match
        if request.method == 'POST' and match and match.url_name == 'catalog_vehicleauction_change':
            return queryset.select_for_update()
        return queryset

    def get_readonly_fields(self, request, obj=None):
        if obj:
            fields = (*self.readonly_fields, 'listing', 'start_price', 'min_increment', 'starts_at', 'ends_at')
            if obj.starts_at <= timezone.now() or obj.bid_count:
                return (*fields, 'deposit_amount')
            return fields
        return self.readonly_fields

    def save_model(self, request, obj, form, change):
        if change:
            fields = ['published', 'updated_at']
            if 'deposit_amount' in form.changed_data and obj.starts_at > timezone.now() and not obj.bid_count:
                fields.append('deposit_amount')
            obj.save(update_fields=fields)
        else:
            super().save_model(request, obj, form, change)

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


class VehicleListingImageInline(admin.TabularInline):
    model = VehicleListingImage
    form = VehicleListingImageAdminForm
    extra = 0
    readonly_fields = ("file_size", "mime_type", "created_at")


@admin.register(VehicleListing)
class VehicleListingAdmin(admin.ModelAdmin):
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
    list_editable = ("status",)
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
    readonly_fields = ("view_count", "created_at", "updated_at")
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
            obj.published_at = obj.published_at or timezone.now()
            obj.rejection_reason = ""
        elif obj.status in {
            VehicleListing.Status.PENDING,
            VehicleListing.Status.REJECTED,
        }:
            obj.published_at = None
        super().save_model(request, obj, form, change)

    @admin.action(description="تایید و انتشار آگهی‌های انتخاب‌شده")
    def approve_selected(self, request, queryset) -> None:
        updated = queryset.update(
            status=VehicleListing.Status.ACTIVE,
            is_instant_sale=False,
            is_special_sale=False,
            rejection_reason="",
            published_at=timezone.now(),
            updated_at=timezone.now(),
        )
        self.message_user(request, f"{updated} آگهی تایید و منتشر شد.")

    @admin.action(description="انتشار آگهی‌های انتخاب‌شده به‌عنوان فروش فوری")
    def publish_as_instant(self, request, queryset) -> None:
        updated = queryset.update(
            status=VehicleListing.Status.ACTIVE,
            is_instant_sale=True,
            is_special_sale=False,
            rejection_reason="",
            published_at=timezone.now(),
            updated_at=timezone.now(),
        )
        self.message_user(request, f"{updated} آگهی در فروش فوری منتشر شد.")

    @admin.action(description="انتشار آگهی‌های انتخاب‌شده به‌عنوان فروش ویژه")
    def publish_as_special(self, request, queryset) -> None:
        updated = queryset.update(
            status=VehicleListing.Status.ACTIVE,
            is_instant_sale=False,
            is_special_sale=True,
            rejection_reason="",
            published_at=timezone.now(),
            updated_at=timezone.now(),
        )
        self.message_user(request, f"{updated} آگهی در فروش ویژه منتشر شد.")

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
