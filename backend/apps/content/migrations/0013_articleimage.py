import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
import apps.content.models


class Migration(migrations.Migration):
    dependencies = [
        ('content', '0012_article_is_archived_educationalvideo_is_archived_and_more'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [migrations.CreateModel(
        name='ArticleImage',
        fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('image', models.ImageField(upload_to=apps.content.models.article_image_upload_to)),
            ('original_name', models.CharField(editable=False, max_length=180)),
            ('alt_text', models.CharField(blank=True, max_length=300)),
            ('width', models.PositiveIntegerField(editable=False)),
            ('height', models.PositiveIntegerField(editable=False)),
            ('size', models.PositiveIntegerField(editable=False)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('created_by', models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
        ],
        options={'ordering': ('-id',)},
    )]
