from django.conf import settings
from django.db import models


class GalleryPlan(models.Model):
    tier = models.CharField(max_length=12, choices=[('standard', 'عادی'), ('pro', 'حرفه‌ای'), ('agency', 'نمایندگی')], default='standard')
    business = models.ForeignKey('businesses.BusinessProfile', on_delete=models.PROTECT)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField(db_index=True)
    term_months = models.PositiveSmallIntegerField(default=3, choices=[(3, '۳ ماه'), (6, '۶ ماه'), (12, '۱۲ ماه')])
    replaced_by = models.OneToOneField('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='replaces')


class GalleryCycle(models.Model):
    plan = models.ForeignKey(GalleryPlan, on_delete=models.PROTECT)
    number = models.PositiveSmallIntegerField()
    extra_credits = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['plan', 'number'], name='gallery_cycle_unique')]


class GalleryAllocation(models.Model):
    cycle = models.ForeignKey(GalleryCycle, on_delete=models.PROTECT, related_name='allocations')
    listing = models.OneToOneField('catalog.VehicleListing', null=True, on_delete=models.SET_NULL)
    consumed = models.BooleanField(default=False)


class GalleryPurchase(models.Model):
    tier = models.CharField(max_length=12, default='standard')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    request_id = models.UUIDField()
    kind = models.CharField(max_length=12)
    amount = models.PositiveBigIntegerField()
    initial_debit = models.PositiveBigIntegerField()
    sandbox_debit = models.PositiveBigIntegerField()
    plan = models.ForeignKey(GalleryPlan, on_delete=models.PROTECT)
    cycle = models.ForeignKey(GalleryCycle, null=True, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'request_id'], name='gallery_purchase_replay_unique')]


class GalleryBoost(models.Model):
    cycle = models.ForeignKey(GalleryCycle, on_delete=models.PROTECT, related_name='boosts')
    listing = models.ForeignKey('catalog.VehicleListing', null=True, on_delete=models.SET_NULL)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    request_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'request_id'], name='gallery_boost_replay_unique')]


class AgencyPin(models.Model):
    cycle = models.ForeignKey(GalleryCycle, on_delete=models.PROTECT, related_name='pins')
    listing = models.ForeignKey('catalog.VehicleListing', null=True, on_delete=models.SET_NULL)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    request_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)
    ends_at = models.DateTimeField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'request_id'], name='agency_pin_replay_unique')]
