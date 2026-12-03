from django.db import connection, transaction
from django.db.models import Exists, F, OuterRef
from django.db.models.functions import Now
from django.utils import timezone

from apps.accounts.services.referral_points import award_auction_trade_points
from apps.catalog.models import AuctionResult, VehicleAuction, VehicleAuctionBid
from apps.operations.models import AuctionDeposit, Notification


def notify_result(result, seller_message, winner_message=None):
    listing = result.auction.listing
    title = f"{listing.brand_name} {listing.model_name} (مزایدهٔ {result.auction_id})"
    notices = [Notification(auction_id=result.auction_id, user_id=result.seller_id, title=f"{seller_message} {title}"[:250])]
    if winner_message and result.winning_bid_id:
        notices.append(Notification(
            auction_id=result.auction_id,
            user_id=result.winning_bid.bidder_id,
            title=f"{winner_message} {title}"[:250],
        ))
    Notification.objects.bulk_create(notices)


@transaction.atomic
def finalize_auction(auction_id):
    eligible = VehicleAuction.objects.filter(pk=auction_id, published=True, ends_at__lte=Now())
    if not connection.features.has_select_for_update:
        eligible.update(published=F("published"))
    auction = eligible.select_for_update().first()
    if not auction:
        return False
    if AuctionResult.objects.filter(auction=auction).exists():
        return False
    winner = auction.bids.order_by("-amount", "id").first()
    result = AuctionResult.objects.create(
        auction=auction,
        winning_bid=winner,
        seller_id=auction.listing.owner_id,
        status=AuctionResult.Status.PENDING if winner else AuctionResult.Status.NO_BIDS,
    )
    if winner:
        notify_result(result, "برنده مشخص شد. معامله در انتظار تأیید است.", "شما برنده شدید. معامله در انتظار تأیید است.")
    else:
        notify_result(result, "مزایده بدون پیشنهاد پایان یافت.")
    return True


def finalize_due_auctions(limit=100):
    ids = list(VehicleAuction.objects.filter(
        published=True, ends_at__lte=timezone.now(), result__isnull=True,
    ).order_by("ends_at", "pk").values_list("pk", flat=True)[:limit])
    return sum(finalize_auction(pk) for pk in ids)


@transaction.atomic
def update_result(auction_id, *, status=None, confirm_party=None):
    queryset = AuctionResult.objects.filter(auction_id=auction_id)
    if not connection.features.has_select_for_update:
        queryset.update(status=F("status"))
    result = queryset.select_for_update().first()
    if not result:
        return False
    field = {"buyer": "buyer_confirmed_at", "seller": "seller_confirmed_at"}.get(confirm_party)
    if field and result.status in (AuctionResult.Status.PENDING, AuctionResult.Status.COMPLETED) and getattr(result, field):
        return True
    if status and result.status == status:
        return True
    if result.status != AuctionResult.Status.PENDING and not (field and result.status == AuctionResult.Status.COMPLETED):
        return False
    fields = ["updated_at"]
    if field:
        setattr(result, field, timezone.now())
        fields.append(field)
        if result.status == AuctionResult.Status.PENDING and result.buyer_confirmed_at and result.seller_confirmed_at:
            status = AuctionResult.Status.COMPLETED
    if status:
        result.status = status
        fields.append("status")
    result.save(update_fields=fields)
    if result.status == AuctionResult.Status.COMPLETED:
        award_auction_trade_points(result)
    if status:
        message = "معامله تکمیل شد." if status == AuctionResult.Status.COMPLETED else "معامله لغو شد."
        notify_result(result, message, message)
    return True


def update_deposit(auction_id, amount):
    return VehicleAuction.objects.filter(
        pk=auction_id, starts_at__gt=Now(), bid_count=0, result__isnull=True,
    ).filter(
        ~Exists(VehicleAuctionBid.objects.filter(auction_id=OuterRef('pk'))),
        ~Exists(AuctionDeposit.objects.filter(auction_id=OuterRef('pk'))),
    ).update(deposit_amount=amount, updated_at=Now()) == 1
