from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('businesses', '0007_businessreview')]
    operations = [
        migrations.AddField(model_name='galleryplan', name='term_months', field=models.PositiveSmallIntegerField(default=3, choices=[(3, '۳ ماه'), (6, '۶ ماه'), (12, '۱۲ ماه')])),
        migrations.AddField(model_name='galleryplan', name='replaced_by', field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='replaces', to='businesses.galleryplan')),
    ]
