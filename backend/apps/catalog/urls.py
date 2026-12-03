from django.urls import path
from .listing_plans import listing_plan
from rest_framework.routers import SimpleRouter
from apps.catalog.auctions import admin_auction_change, admin_auction_list, auction_bid, auction_detail, auction_list, auction_profile, my_auctions
from apps.catalog.auction_admin import admin_auction_candidates, admin_auction_configuration, admin_auction_publication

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
    path('listing-plan/', listing_plan),
    path('auctions/mine/', my_auctions),
    path('auctions/admin/', admin_auction_list),
    path('auctions/admin/candidates/', admin_auction_candidates),
    path('auctions/admin/<int:pk>/configuration/', admin_auction_configuration),
    path('auctions/admin/<int:pk>/publish/', admin_auction_publication, {'action': 'publish'}),
    path('auctions/admin/<int:pk>/withdraw/', admin_auction_publication, {'action': 'withdraw'}),
    path('auctions/admin/<int:pk>/archive/', admin_auction_publication, {'action': 'archive'}),
    path('auctions/admin/<int:pk>/', admin_auction_change),
    path('auctions/profiles/<int:pk>/', auction_profile),
    path('auctions/', auction_list, name='auction-list'),
    path('auctions/<int:pk>/', auction_detail, name='auction-detail'),
    path('auctions/<int:pk>/bids/', auction_bid, name='auction-bid'),
] + router.urls
