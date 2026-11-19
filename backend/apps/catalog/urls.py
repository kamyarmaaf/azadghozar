from django.urls import path
from rest_framework.routers import SimpleRouter
from apps.catalog.auctions import admin_auction_change, admin_auction_list, auction_bid, auction_detail, auction_list, auction_profile, my_auctions

from apps.catalog.views import (
    BrandViewSet,
    BodyTypeViewSet,
    ListingFavoriteViewSet,
    VehicleListingViewSet,
    VehicleModelViewSet,
    VehicleTrimViewSet,
)
from apps.catalog.messaging import ListingConversationViewSet


app_name = "catalog"

router = SimpleRouter()
router.register("brands", BrandViewSet, basename="brand")
router.register("body-types", BodyTypeViewSet, basename="body-type")
router.register("models", VehicleModelViewSet, basename="vehicle-model")
router.register("trims", VehicleTrimViewSet, basename="vehicle-trim")
router.register("listings", VehicleListingViewSet, basename="vehicle-listing")
router.register("favorites", ListingFavoriteViewSet, basename="listing-favorite")
router.register("conversations", ListingConversationViewSet, basename="listing-conversation")

urlpatterns = [
    path('auctions/mine/', my_auctions),
    path('auctions/admin/', admin_auction_list),
    path('auctions/admin/<int:pk>/', admin_auction_change),
    path('auctions/profiles/<int:pk>/', auction_profile),
    path('auctions/', auction_list, name='auction-list'),
    path('auctions/<int:pk>/', auction_detail, name='auction-detail'),
    path('auctions/<int:pk>/bids/', auction_bid, name='auction-bid'),
] + router.urls
