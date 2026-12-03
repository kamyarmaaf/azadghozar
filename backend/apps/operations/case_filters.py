"""Bounded, private case searches; filtering never changes the access scope."""
from django.db.models import Q
from rest_framework import serializers

from .models import OrganizationCase

DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')


class CaseFilters(serializers.Serializer):
    q = serializers.CharField(max_length=100, required=False, allow_blank=True)
    requester = serializers.CharField(max_length=100, required=False, allow_blank=True)
    status = serializers.ChoiceField(choices=OrganizationCase.Status.choices, required=False, allow_blank=True)

    def validate(self, data):
        for name in ('q', 'requester'):
            if len(data.get(name, '').split()) > 8:
                raise serializers.ValidationError({name: 'برای جست‌وجو حداکثر ۸ واژه وارد کنید.'})
        return data


def filter_cases(queryset, params, *, reviewer):
    # Personal lists keep their existing owner-only scope, even if a requester is forged.
    search_params = params if reviewer else {name: params[name] for name in ('q', 'status') if name in params}
    form = CaseFilters(data=search_params)
    form.is_valid(raise_exception=True)
    data = form.validated_data
    if data.get('status'):
        queryset = queryset.filter(status=data['status'])
    for word in data.get('q', '').translate(DIGITS).split():
        match = Q(subject__icontains=word)
        if word.isascii() and word.isdigit() and len(word) <= 18:
            match |= Q(pk=int(word))
        queryset = queryset.filter(match)
    applicant = data.get('requester', '').translate(DIGITS)
    # A bare short number is a user ID; complete Iranian phone numbers use phone search.
    if applicant.isascii() and applicant.isdigit() and not (
        (len(applicant) == 11 and applicant.startswith('09'))
        or (len(applicant) == 12 and applicant.startswith('98'))
        or (len(applicant) == 14 and applicant.startswith('0098'))
    ):
        return queryset.filter(requester_id=int(applicant)).order_by('-id') if len(applicant) <= 18 else queryset.none()
    for word in applicant.split():
        phone = word.replace('-', '').removeprefix('+')
        if phone.startswith('09') and len(phone) == 11:
            phone = '98' + phone[1:]
        elif phone.startswith('0098'):
            phone = phone[2:]
        match = (Q(requester__first_name__icontains=word) | Q(requester__last_name__icontains=word)
                 | Q(requester__username__icontains=word))
        if phone and phone.isascii() and phone.isdigit():
            match |= Q(requester__phone_number__icontains=phone)
        if word.isascii() and word.isdigit() and len(word) <= 18:
            match |= Q(requester_id=int(word))
        queryset = queryset.filter(match)
    return queryset.order_by('-id')


class PrivateCaseListMixin:
    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response
