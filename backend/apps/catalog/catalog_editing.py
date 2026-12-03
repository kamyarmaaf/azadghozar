"""Protect public identifiers and the text snapshots already stored on listings."""
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from .models import Brand, BodyType, VehicleListing, VehicleModel, VehicleTrim


def brand_names(brand):
    query = Q(brand_name__iexact=brand.name)
    if brand.name_fa:
        query |= Q(brand_name__iexact=brand.name_fa)
    return query


def protect_catalog_update(item, attrs):
    if hasattr(item, 'slug') and 'slug' in attrs and attrs['slug'] != item.slug:
        raise ValidationError({'slug': 'نامک رکورد ثبت‌شده ثابت است تا نشانی‌های قبلی معتبر بمانند.'})
    parent = 'brand' if isinstance(item, VehicleModel) else 'vehicle_model' if isinstance(item, VehicleTrim) else None
    if parent and parent in attrs and attrs[parent].pk != getattr(item, parent + '_id'):
        raise ValidationError({parent: 'والد رکورد ثبت‌شده ثابت است؛ رکورد جدیدی در والد درست بسازید و مورد قبلی را غیرفعال کنید.'})
    for field in ('name', 'name_fa'):
        if field not in attrs or not hasattr(item, field):
            continue
        before, after = getattr(item, field), attrs[field]
        if not before or before.casefold() == after.casefold():
            continue
        if isinstance(item, Brand):
            used = VehicleListing.objects.filter(brand_name__iexact=before)
        elif isinstance(item, BodyType):
            used = VehicleListing.objects.filter(body_type__iexact=before)
        elif isinstance(item, VehicleModel):
            used = VehicleListing.objects.filter(brand_names(item.brand), model_name__iexact=before)
        else:
            model = item.vehicle_model
            names = Q(model_name__iexact=model.name)
            if model.name_fa:
                names |= Q(model_name__iexact=model.name_fa)
            used = VehicleListing.objects.filter(brand_names(model.brand), names, trim_name__iexact=before)
        if used.exists():
            raise ValidationError({field: 'این نام در آگهی‌های قبلی استفاده شده است. برای حفظ ارتباط آن‌ها، مورد جدید بسازید و مورد قبلی را غیرفعال کنید.'})
