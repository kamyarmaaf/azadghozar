from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.utils.deconstruct import deconstructible


@deconstructible
class PrivateVehicleStorage(FileSystemStorage):
    @property
    def base_location(self):
        return str(settings.SMART_VEHICLE_PRIVATE_ROOT)

    @property
    def location(self):
        return str(Path(self.base_location).resolve())

    def url(self, name):
        raise NotImplementedError('Private documents have no public URL.')


private_storage = PrivateVehicleStorage()


def document_path(instance, filename):
    return f'smart-vehicles/{instance.vehicle_id}/{uuid4().hex}'
