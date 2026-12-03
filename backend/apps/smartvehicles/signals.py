from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver
from .models import VehicleDocument


@receiver(post_delete, sender=VehicleDocument)
def delete_private_file(sender, instance, **kwargs):
    name, storage = instance.file.name, instance.file.storage
    if name:
        transaction.on_commit(lambda: storage.delete(name))
