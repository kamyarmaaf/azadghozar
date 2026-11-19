from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("operations", "0007_notification_auction")]

    operations = [
        migrations.AlterField(
            model_name="homepagebanner",
            name="image",
            field=models.ImageField(blank=True, upload_to="content/banners/"),
        ),
        migrations.AddField(
            model_name="homepagebanner",
            name="video",
            field=models.FileField(blank=True, upload_to="content/banners/videos/"),
        ),
    ]
