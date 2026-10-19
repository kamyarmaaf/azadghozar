from typing import Any

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.models import User
from apps.service_requests.models import ServiceRequest, ServiceRequestEvent


ALLOWED_STATUS_TRANSITIONS: dict[str, set[str]] = {
    ServiceRequest.Status.NEW: {
        ServiceRequest.Status.REVIEWING,
        ServiceRequest.Status.ASSIGNED,
        ServiceRequest.Status.CANCELLED,
    },
    ServiceRequest.Status.REVIEWING: {
        ServiceRequest.Status.ASSIGNED,
        ServiceRequest.Status.IN_PROGRESS,
        ServiceRequest.Status.CANCELLED,
    },
    ServiceRequest.Status.ASSIGNED: {
        ServiceRequest.Status.IN_PROGRESS,
        ServiceRequest.Status.CANCELLED,
    },
    ServiceRequest.Status.IN_PROGRESS: {
        ServiceRequest.Status.COMPLETED,
        ServiceRequest.Status.CANCELLED,
    },
    ServiceRequest.Status.COMPLETED: set(),
    ServiceRequest.Status.CANCELLED: set(),
}


@transaction.atomic
def update_service_request(
    *,
    request_id: int,
    changes: dict[str, Any],
    actor: User,
) -> ServiceRequest:
    service_request = ServiceRequest.objects.select_for_update().get(
        pk=request_id
    )
    # Recheck assignment after the row lock, not only in the view's queryset.
    if not actor.is_staff and (
        actor.role != User.Role.EXPERT or not actor.is_active
        or service_request.assigned_expert_id != actor.pk
    ):
        raise PermissionDenied("این درخواست به شما ارجاع نشده است.")
    previous_notes = (service_request.admin_note, service_request.expert_note)
    previous_status = service_request.status
    if previous_status in {ServiceRequest.Status.COMPLETED, ServiceRequest.Status.CANCELLED}:
        if any(field in changes and changes[field] != getattr(service_request, field)
               for field in ("assigned_expert", "scheduled_for")):
            raise ValidationError({"scheduled_for": "کارشناس و نوبت درخواست بسته‌شده قابل تغییر نیست."})
    previous_expert_id = service_request.assigned_expert_id
    previous_schedule = service_request.scheduled_for
    target_status = changes.get("status", previous_status)
    assigned_expert = changes.get("assigned_expert")

    if (
        assigned_expert is not None
        and previous_status
        in {ServiceRequest.Status.NEW, ServiceRequest.Status.REVIEWING}
        and "status" not in changes
    ):
        target_status = ServiceRequest.Status.ASSIGNED

    if (
        target_status != previous_status
        and target_status not in ALLOWED_STATUS_TRANSITIONS[previous_status]
    ):
        raise ValidationError(
            {"status": "This service request status transition is not allowed."}
        )

    effective_expert = changes.get(
        "assigned_expert",
        service_request.assigned_expert,
    )
    if (
        target_status
        in {
            ServiceRequest.Status.ASSIGNED,
            ServiceRequest.Status.IN_PROGRESS,
            ServiceRequest.Status.COMPLETED,
        }
        and effective_expert is None
    ):
        raise ValidationError(
            {"assigned_expert": "Assign an active expert before this status."}
        )

    schedule = changes.get("scheduled_for", previous_schedule)
    if schedule and ("scheduled_for" in changes or "assigned_expert" in changes):
        if target_status in {ServiceRequest.Status.COMPLETED, ServiceRequest.Status.CANCELLED}:
            raise ValidationError({"scheduled_for": "درخواست بسته‌شده قابل زمان‌بندی نیست."})
        if schedule <= timezone.now():
            raise ValidationError({"scheduled_for": "زمان نوبت باید در آینده باشد."})
        if not effective_expert:
            raise ValidationError({"assigned_expert": "ابتدا کارشناس را تعیین کنید."})
        # Serialize bookings for the same expert to prevent concurrent overlaps.
        User.objects.select_for_update().get(pk=effective_expert.pk)
        from datetime import timedelta
        if ServiceRequest.objects.filter(
            assigned_expert=effective_expert,
            scheduled_for__gt=schedule - timedelta(hours=1),
            scheduled_for__lt=schedule + timedelta(hours=1),
        ).exclude(pk=service_request.pk).exclude(status__in=["completed", "cancelled"]).exists():
            raise ValidationError({"scheduled_for": "این بازه یک‌ساعته برای کارشناس رزرو شده است."})

    changes["status"] = target_status
    for field, value in changes.items():
        setattr(service_request, field, value)

    if target_status == ServiceRequest.Status.COMPLETED and previous_status != target_status:
        service_request.completed_at = timezone.now()

    update_fields = {*changes.keys(), "updated_at"}
    if target_status == ServiceRequest.Status.COMPLETED and previous_status != target_status:
        update_fields.add("completed_at")
    service_request.save(update_fields=update_fields)

    assignment_changed = (
        service_request.assigned_expert_id != previous_expert_id
    )
    if target_status != previous_status or assignment_changed or previous_schedule != service_request.scheduled_for or previous_notes != (service_request.admin_note, service_request.expert_note):
        note = str(
            changes.get("admin_note") or changes.get("expert_note") or ""
        )
        ServiceRequestEvent.objects.create(
            service_request=service_request,
            actor=actor,
            from_status=previous_status,
            to_status=target_status,
            note=note,
        )

    return service_request
