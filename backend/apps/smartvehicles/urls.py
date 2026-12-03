from rest_framework.routers import SimpleRouter
from .views import VehicleViewSet
from .operator_views import OwnerGrantViewSet, OperatorRecordViewSet

router = SimpleRouter()
router.register('vehicles', VehicleViewSet, basename='private-vehicle')
router.register(r'vehicles/(?P<vehicle_id>[0-9a-f-]{36})/grants', OwnerGrantViewSet, basename='vehicle-grant')
router.register('operator/records', OperatorRecordViewSet, basename='operator-record')
urlpatterns = router.urls
