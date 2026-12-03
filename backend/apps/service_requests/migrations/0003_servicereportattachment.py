import uuid
import django.db.models.deletion
import apps.smartvehicles.storage
import apps.service_requests.report_storage
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('service_requests', '0002_listing_visit_request')]
    operations = [migrations.CreateModel(
        name='ServiceReportAttachment',
        fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('file', models.FileField(storage=apps.smartvehicles.storage.PrivateVehicleStorage(), upload_to=apps.service_requests.report_storage.report_path)),
            ('original_name', models.CharField(max_length=180)),
            ('content_type', models.CharField(max_length=64)),
            ('size', models.PositiveIntegerField()),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('service_request', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='report_attachments', to='service_requests.servicerequest')),
        ], options={'ordering': ('created_at', 'id')},
    )]
