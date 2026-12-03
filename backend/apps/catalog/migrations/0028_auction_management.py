import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def mark_known_publications(apps, schema_editor):
    auction = apps.get_model('catalog', 'VehicleAuction')
    auction.objects.using(schema_editor.connection.alias).filter(
        models.Q(published=True) | models.Q(bids__isnull=False),
    ).update(first_published_at=models.F('created_at'))


class Migration(migrations.Migration):
    dependencies = [('catalog', '0027_vehiclelisting_pinned_until'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.AddField(model_name='vehicleauction', name='created_by', field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_auctions', to=settings.AUTH_USER_MODEL)),
        migrations.AddField(model_name='vehicleauction', name='creation_request_id', field=models.UUIDField(blank=True, editable=False, null=True)),
        migrations.AddField(model_name='vehicleauction', name='creation_fingerprint', field=models.CharField(blank=True, editable=False, max_length=64)),
        migrations.AddField(model_name='vehicleauction', name='first_published_at', field=models.DateTimeField(blank=True, editable=False, null=True)),
        migrations.AddConstraint(model_name='vehicleauction', constraint=models.UniqueConstraint(condition=models.Q(creation_request_id__isnull=False), fields=('created_by', 'creation_request_id'), name='auction_creation_request_unique')),
        migrations.RunPython(mark_known_publications, migrations.RunPython.noop),
    ]
