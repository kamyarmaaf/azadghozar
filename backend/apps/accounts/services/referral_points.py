"""One-time awards after verified signup; no monetary credit or redemption."""
from django.db import transaction
from apps.accounts.models import Referral, ReferralPointEntry
from apps.operations.models import SiteSettings


@transaction.atomic
def award_referral_points(referral):
    # Lock the referral so duplicate calls serialize and rules cannot be reapplied.
    referral = Referral.objects.select_for_update().select_related("referee").get(pk=referral.pk)
    if referral.reward_type != Referral.RewardType.POINTS:
        raise ValueError("Legacy monetary referrals must not be converted implicitly.")
    if referral.referrer_id == referral.referee_id or not referral.referee.is_phone_verified:
        raise ValueError("Referral points require a distinct, phone-verified new account.")
    if referral.point_entries.exists():
        return
    config = SiteSettings.objects.filter(pk=1).first() or SiteSettings()
    for user_id, reason, amount in (
        (referral.referrer_id, ReferralPointEntry.Reason.INVITER, config.referral_inviter_points),
        (referral.referee_id, ReferralPointEntry.Reason.INVITEE, config.referral_invitee_points),
    ):
        # A zero entry records the once-only decision when a rule is disabled.
        ReferralPointEntry.objects.get_or_create(user_id=user_id, referral=referral, reason=reason, defaults={"points": amount})
