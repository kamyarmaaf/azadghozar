from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from apps.service_requests.models import ServiceRequestEvent
from .models import Notification
from apps.catalog.models import VehicleListing


@receiver(post_save, sender=ServiceRequestEvent)
def service_notification(sender, instance, created, raw=False, **kwargs):
    if created and not raw and instance.service_request.requester_id:
        item = instance.service_request
        Notification.objects.create(user_id=item.requester_id, title=f"{item.get_service_type_display()}: {item.get_status_display()}")


@receiver(pre_save, sender=VehicleListing)
def remember_listing_status(sender, instance, raw=False, **kwargs):
    if not raw:
        instance._previous_notice_status = sender.objects.filter(pk=instance.pk).values_list("status", flat=True).first() if instance.pk else None


@receiver(post_save, sender=VehicleListing)
def listing_notification(sender, instance, created, raw=False, **kwargs):
    if not raw and not created and getattr(instance, "_previous_notice_status", instance.status) != instance.status:
        Notification.objects.create(user_id=instance.owner_id, title=f"آگهی {instance.brand_name} {instance.model_name}: {instance.get_status_display()}")


from apps.service_requests.models import ListingVisitRequest


@receiver(pre_save, sender=ListingVisitRequest)
def remember_visit_status(sender, instance, raw=False, **kwargs):
    if not raw:
        instance._previous_notice_status = sender.objects.filter(pk=instance.pk).values_list("status", flat=True).first() if instance.pk else None


@receiver(post_save, sender=ListingVisitRequest)
def visit_notification(sender, instance, created, raw=False, **kwargs):
    if raw or (not created and getattr(instance, "_previous_notice_status", instance.status) == instance.status):
        return
    title = f"بازدید {instance.listing.brand_name} {instance.listing.model_name}: {instance.get_status_display()}"[:250]
    recipients = {instance.listing.owner_id}
    if instance.requester_id:
        recipients.add(instance.requester_id)
    Notification.objects.bulk_create([Notification(user_id=user_id, title=title) for user_id in recipients])
