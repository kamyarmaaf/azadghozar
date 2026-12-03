from django.db.models import Q


def normalize_search(value):
    value = str(value).translate(str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك', '01234567890123456789یک'))
    value = ' '.join(value.replace('\u200c', ' ').split())
    if value.isdigit() and value.startswith('09') and len(value) >= 4:
        value = '+98' + value[1:]
    return value


def text_query(fields, text):
    query = Q()
    for word in text.split()[:8]:
        part = Q()
        for field in fields:
            part |= Q(**{field + '__icontains': word})
        query &= part
    return query


def numeric_id(text):
    return int(text) if text.isascii() and text.isdigit() and len(text) <= 19 and 0 < int(text) <= 9223372036854775807 else None
