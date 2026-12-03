from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from .models import AuthSession, User


@receiver(pre_save, sender=User)
def remember_password_change(sender, instance, raw=False, update_fields=None, **kwargs):
    instance._revoke_saved_sessions = False
    if raw or instance._state.adding or (update_fields is not None and 'password' not in update_fields):
        return
    previous = sender.objects.filter(pk=instance.pk).values_list('password', flat=True).first()
    instance._revoke_saved_sessions = previous is not None and previous != instance.password


@receiver(post_save, sender=User)
def revoke_after_password_change(sender, instance, created, raw=False, **kwargs):
    if not raw and not created and getattr(instance, '_revoke_saved_sessions', False):
        AuthSession.objects.filter(user=instance, revoked_at__isnull=True).update(revoked_at=timezone.now())
