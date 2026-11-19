from datetime import timedelta

import django.db.models.deletion
from django.db import migrations, models


def link_service_notifications(apps, schema_editor):
    notifications = apps.get_model("operations", "Notification").objects.using(schema_editor.connection.alias)
    events = apps.get_model("service_requests", "ServiceRequestEvent").objects.using(schema_editor.connection.alias)
    service_labels = dict(apps.get_model("service_requests", "ServiceRequest")._meta.get_field("service_type").choices)
    status_labels = dict(apps.get_model("service_requests", "ServiceRequest")._meta.get_field("status").choices)
    for notice in notifications.filter(service_event__isnull=True).iterator(chunk_size=200):
        candidates = list(events.filter(
            service_request__requester_id=notice.user_id,
            created_at__gte=notice.created_at - timedelta(seconds=1),
            created_at__lte=notice.created_at,
        ).select_related("service_request").order_by("id")[:2])
        if len(candidates) != 1:
            continue
        event = candidates[0]
        item = event.service_request
        title = f"{service_labels.get(item.service_type)}: {status_labels.get(event.to_status)}"
        if notice.title == title:
            notifications.filter(pk=notice.pk).update(
                service_event=event,
                body=event.note if event.from_status else "درخواست شما ثبت شد و برای بررسی در صف خدمات قرار گرفت.",
            )


class Migration(migrations.Migration):
    dependencies = [
        ("operations", "0009_activity_points"),
        ("service_requests", "0002_listing_visit_request"),
    ]

    operations = [
        migrations.AddField(model_name="notification", name="body", field=models.TextField(blank=True, default="")),
        migrations.AddField(
            model_name="notification", name="service_event",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, to="service_requests.servicerequestevent"),
        ),
        migrations.RunPython(link_service_notifications, migrations.RunPython.noop),
    ]
