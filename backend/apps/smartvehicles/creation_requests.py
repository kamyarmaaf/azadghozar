"""Bind a creation intent to validated original input, even after later vehicle edits."""
import hashlib
import hmac
import json

from rest_framework.exceptions import APIException
from .models import VehicleRecord

CREATION_FIELDS = ('brand', 'model', 'year', 'mileage', 'color', 'fuel', 'transmission', 'body_type', 'notes')


class VehicleCreationConflict(APIException):
    status_code = 409
    default_code = 'vehicle_creation_conflict'
    default_detail = {
        'detail': 'این شناسهٔ ثبت قبلاً برای اطلاعات متفاوت استفاده شده است. فهرست خودروها را بررسی کنید؛ برای خودروی جدید فرم ثبت تازه باز کنید.',
        'code': 'vehicle_creation_conflict',
    }


def creation_fingerprint(validated_data):
    values = {name: validated_data[name] if name in validated_data else VehicleRecord._meta.get_field(name).get_default()
        for name in CREATION_FIELDS}
    return hashlib.sha256(json.dumps(values, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')).hexdigest()


def require_matching_creation(vehicle, fingerprint):
    if not vehicle.creation_fingerprint:
        # Historical records have no trustworthy original payload. Current
        # vehicle fields may have been edited, so guessing a backfill is unsafe.
        raise VehicleCreationConflict({
            'detail': 'اطلاعات اولیهٔ این شناسهٔ ثبت قدیمی قابل تطبیق نیست. پیش از ثبت دوباره، فهرست خودروهای خود را بررسی کنید.',
            'code': 'vehicle_creation_unverifiable',
        })
    if not hmac.compare_digest(vehicle.creation_fingerprint, fingerprint):
        raise VehicleCreationConflict()
