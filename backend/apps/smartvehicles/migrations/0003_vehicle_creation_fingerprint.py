from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('smartvehicles', '0002_operator_consent')]
    operations = [migrations.AddField(
        model_name='vehiclerecord', name='creation_fingerprint',
        field=models.CharField(max_length=64, blank=True, default='', editable=False),
    )]
