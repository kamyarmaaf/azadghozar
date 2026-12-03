import uuid
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('smartvehicles', '0001_initial'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.CreateModel(name='OperatorGrant', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('request_id', models.UUIDField(default=uuid.uuid4)),
            ('allow_services', models.BooleanField(default=False)),
            ('allow_documents', models.BooleanField(default=False)),
            ('expires_at', models.DateTimeField()),
            ('revoked_at', models.DateTimeField(null=True, blank=True)),
            ('reviewed_at', models.DateTimeField(null=True, blank=True)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('vehicle', models.ForeignKey(to='smartvehicles.vehiclerecord', on_delete=django.db.models.deletion.CASCADE, related_name='operator_grants')),
            ('operator', models.ForeignKey(to=settings.AUTH_USER_MODEL, on_delete=django.db.models.deletion.CASCADE, related_name='vehicle_grants')),
        ], options={'ordering': ['-created_at', '-id'],
            'indexes': [models.Index(fields=['operator', '-created_at', '-id'], name='smart_grant_operator_idx')],
            'constraints': [models.UniqueConstraint(fields=['vehicle', 'request_id'], name='smart_grant_request_unique')]}),
        migrations.CreateModel(name='OperatorReview', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('request_id', models.UUIDField(default=uuid.uuid4)),
            ('body', models.TextField(max_length=3000)),
            ('vehicle_version', models.PositiveIntegerField()),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('grant', models.ForeignKey(to='smartvehicles.operatorgrant', on_delete=django.db.models.deletion.CASCADE, related_name='reviews')),
        ], options={'ordering': ['-created_at', '-id'],
            'constraints': [models.UniqueConstraint(fields=['grant', 'request_id'], name='smart_review_request_unique')]}),
    ]
