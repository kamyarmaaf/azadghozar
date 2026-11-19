from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("content", "0007_support_ai_guest_chat")]

    operations = [
        migrations.AddField(
            model_name="supportconversation",
            name="contact_name",
            field=models.CharField(blank=True, max_length=120),
        ),
        migrations.AddField(
            model_name="supportconversation",
            name="contact_phone",
            field=models.CharField(blank=True, max_length=16),
        ),
        migrations.AlterField(
            model_name="supportconversation",
            name="status",
            field=models.CharField(
                choices=[("open", "باز"), ("waiting", "در انتظار پشتیبان"), ("closed", "بسته")],
                db_index=True, default="open", max_length=12,
            ),
        ),
        migrations.AddField(
            model_name="supportmessage",
            name="is_handoff",
            field=models.BooleanField(default=False, editable=False),
        ),
    ]
