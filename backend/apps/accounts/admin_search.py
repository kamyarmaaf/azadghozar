from django.db.models import Q, Case, When, Value, IntegerField
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from .models import User
from .admin_users import AdminUserSerializer, ADMIN_USER_COLUMNS
from .search_utils import normalize_search, numeric_id, text_query
from apps.catalog.models import VehicleListing


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_search(request):
    field = serializers.CharField(max_length=100, allow_blank=True, trim_whitespace=True)
    query = normalize_search(field.run_validation(request.query_params.get('q', '')))
    results = {'users': [], 'listings': [], 'more_users': False, 'more_listings': False}
    number = numeric_id(query)
    if len(query) >= 2 or number:
        users = text_query(['first_name', 'last_name', 'username', 'phone_number'], query)
        listings = text_query(['brand_name', 'model_name', 'custom_title', 'owner__first_name', 'owner__last_name', 'owner__phone_number'], query)
        if number:
            users |= Q(pk=number)
            listings |= Q(pk=number)
        people_query = User.objects.filter(users).only(*ADMIN_USER_COLUMNS)
        car_query = VehicleListing.objects.filter(listings)
        if number:
            rank = Case(When(pk=number, then=Value(0)), default=Value(1), output_field=IntegerField())
            people_query = people_query.annotate(exact_rank=rank).order_by('exact_rank', '-id')
            car_query = car_query.annotate(exact_rank=rank).order_by('exact_rank', '-id')
        else:
            people_query = people_query.order_by('-id')
            car_query = car_query.order_by('-id')
        people = list(people_query[:6])
        cars = list(car_query.values('id', 'brand_name', 'model_name', 'production_year', 'status')[:6])
        results = {'users': AdminUserSerializer(people[:5], many=True).data, 'listings': cars[:5],
            'more_users': len(people) > 5, 'more_listings': len(cars) > 5}
    response = Response(results)
    response['Cache-Control'] = 'private, no-store'
    return response
