import re
from rest_framework import serializers
from apps.accounts.services.otp import DIGIT_TRANSLATION_TABLE


def normalize_business_phone(value):
    value = str(value).strip().translate(DIGIT_TRANSLATION_TABLE)
    if not value:
        return ""
    value = re.sub(r"[\s()\-]", "", value)
    if value.startswith("0098"):
        value = "0" + value[4:]
    elif value.startswith("+98"):
        value = "0" + value[3:]
    if not re.fullmatch(r"0[1-9][0-9]{9}", value):
        raise serializers.ValidationError("شماره تماس را با کد شهر و ۱۱ رقم وارد کنید.")
    return value
