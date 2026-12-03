from uuid import uuid4
from apps.smartvehicles.storage import private_storage


def report_path(instance, filename):
    return f'service-reports/{instance.service_request_id}/{uuid4().hex}'
