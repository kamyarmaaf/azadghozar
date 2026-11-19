from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("content", "0008_support_handoff")]

    operations = [
        migrations.CreateModel(
            name="SupportReplySms",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("phone_number", models.CharField(blank=True, max_length=16)),
                ("status", models.CharField(max_length=12, choices=[
                    ("pending", "در صف ارسال"),
                    ("sending", "در حال ارسال"),
                    ("sent", "پذیرفته‌شده توسط پیامک"),
                    ("failed", "ارسال ناموفق یا نامشخص"),
                    ("skipped", "ارسال غیرفعال یا بدون شماره"),
                ])),
                ("message", models.OneToOneField(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="reply_sms",
                    to="content.supportmessage",
                )),
            ],
        ),
    ]
