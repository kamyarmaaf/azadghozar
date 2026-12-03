from django.conf import settings
from django.db import models
from django.db.models import Q


class BusinessReview(models.Model):
    class Status(models.TextChoices):
        PENDING = 'pending', 'در انتظار بررسی'
        APPROVED = 'approved', 'منتشرشده'
        REJECTED = 'rejected', 'منتشرنشده'

    business = models.ForeignKey('businesses.BusinessProfile', on_delete=models.CASCADE, related_name='reviews')
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='business_reviews')
    rating = models.PositiveSmallIntegerField()
    text = models.TextField(max_length=2000)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    moderation_note = models.CharField(max_length=1000, blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='+')
    reviewed_at = models.DateTimeField(null=True)
    reply = models.TextField(max_length=2000, blank=True)
    reply_status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    reply_note = models.CharField(max_length=1000, blank=True)
    replied_at = models.DateTimeField(null=True)
    reply_reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='+')
    reply_reviewed_at = models.DateTimeField(null=True)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['business', 'author'], name='business_review_author_unique'),
            models.CheckConstraint(condition=Q(rating__gte=1, rating__lte=5), name='business_review_rating_range'),
        ]
        indexes = [
            models.Index(fields=['business', 'status', '-created_at', '-id'], name='business_review_public_idx'),
            models.Index(fields=['status', '-id'], name='business_review_queue_idx'),
            models.Index(fields=['reply_status', '-id'], name='business_reply_queue_idx'),
        ]
