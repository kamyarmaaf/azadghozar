from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('content', '0009_support_reply_sms'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]

    operations = [
        migrations.AlterField(model_name='supportconversation', name='user', field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='support_conversation', to=settings.AUTH_USER_MODEL)),
        migrations.AlterField(model_name='supportconversation', name='guest_id', field=models.UUIDField(blank=True, editable=False, null=True)),
        migrations.AlterField(model_name='supportconversation', name='status', field=models.CharField(choices=[('open', 'باز'), ('waiting', 'در انتظار پشتیبان'), ('active', 'در حال رسیدگی'), ('closed', 'بسته')], db_index=True, default='open', max_length=12)),
        migrations.AddField(model_name='supportconversation', name='closed_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='supportconversation', name='closed_by', field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='closed_support_conversations', to=settings.AUTH_USER_MODEL)),
        migrations.AddField(model_name='supportconversation', name='closing_note', field=models.TextField(blank=True, max_length=1000)),
        migrations.AddConstraint(model_name='supportconversation', constraint=models.UniqueConstraint(fields=('user',), condition=models.Q(status__in=('open', 'waiting', 'active')), name='content_support_active_user_uq')),
        migrations.AddConstraint(model_name='supportconversation', constraint=models.UniqueConstraint(fields=('guest_id',), condition=models.Q(status__in=('open', 'waiting', 'active')), name='content_support_active_guest_uq')),
    ]
