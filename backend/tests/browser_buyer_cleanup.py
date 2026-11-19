"""Remove only this buyer journey's isolated fixtures and uploaded media."""
from django.db import connection
from apps.catalog.models import VehicleListing, ListingConversation
from apps.operations.models import Notification

assert connection.settings_dict['NAME'] == 'karvo_test_db'
count = 0
for listing in VehicleListing.objects.filter(owner__username='browser-audit-seller', model_name__startswith='JourneyCamry ', description__startswith='Browser buyer journey fixture '):
    assert not listing.auctions.exists()
    ListingConversation.objects.filter(listing=listing).delete()
    Notification.objects.filter(title__contains=listing.model_name, user__username__startswith='browser-audit-').delete()
    for image in listing.images.all():
        image.file.delete(save=False)
    if listing.video:
        listing.video.delete(save=False)
    listing.delete()
    count += 1
print(f'Removed {count} isolated buyer journey fixtures')
