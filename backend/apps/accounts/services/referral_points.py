"""One-time awards for verified account and marketplace events."""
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


def award_profile_completion_points(user):
    if not user.is_phone_verified or user.profile_completed_at is None:
        return
    config = SiteSettings.objects.filter(pk=1).first() or SiteSettings()
    ReferralPointEntry.objects.get_or_create(
        user=user,
        reason=ReferralPointEntry.Reason.PROFILE,
        defaults={"points": config.profile_completion_points},
    )


def award_auction_trade_points(result):
    if not result.winning_bid_id or not result.buyer_confirmed_at or not result.seller_confirmed_at:
        return
    buyer_id = result.winning_bid.bidder_id
    if buyer_id == result.seller_id:
        return
    config = SiteSettings.objects.filter(pk=1).first() or SiteSettings()
    for user_id, reason, amount in (
        (buyer_id, ReferralPointEntry.Reason.AUCTION_PURCHASE, config.auction_purchase_points),
        (result.seller_id, ReferralPointEntry.Reason.AUCTION_SALE, config.auction_sale_points),
    ):
        ReferralPointEntry.objects.get_or_create(
            auction_result=result,
            reason=reason,
            defaults={"user_id": user_id, "points": amount},
        )
