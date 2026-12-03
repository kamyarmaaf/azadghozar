from datetime import timedelta
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.db.models import F, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response

from apps.operations.models import AuctionDeposit, PaymentGateway, Wallet, WalletTopUp

SANDBOX_LIFETIME = timedelta(minutes=20)
TOPUP_LIMIT = 100_000_000


def lock_wallet(user):
    wallet, _ = Wallet.objects.get_or_create(user=user)
    # Acquire the write lock before checking funds, including on SQLite.
    Wallet.objects.filter(pk=wallet.pk).update(sandbox_credit=F("sandbox_credit"))
    return Wallet.objects.get(pk=wallet.pk)


def held_amount(wallet):
    now = timezone.now()
    return wallet.deposits.filter(
        auction__published=True, auction__ends_at__gt=now,
    ).aggregate(amount=Sum("amount", default=0))["amount"]


def available_balance(wallet, held):
    spendable = wallet.total if settings.WALLET_SANDBOX_ENABLED else wallet.initial_credit
    return max(0, spendable - held)


def reserve_deposit(wallet, auction):
    if not auction.deposit_amount:
        return True
    existing = wallet.deposits.filter(auction=auction).exists()
    if existing:
        return True
    if available_balance(wallet, held_amount(wallet)) < auction.deposit_amount:
        return False
    AuctionDeposit.objects.create(wallet=wallet, auction=auction, amount=auction.deposit_amount)
    return True


def serialize_gateway(gateway):
    return {
        "provider": gateway.provider, "name": gateway.get_provider_display(),
        "enabled": gateway.enabled, "priority": gateway.priority,
    }


def serialize_topup(topup):
    expired = topup.status == WalletTopUp.Status.PENDING and timezone.now() >= topup.created_at + SANDBOX_LIFETIME
    return {
        "id": topup.pk, "amount": str(topup.amount), "provider": topup.gateway_id,
        "gateway_name": topup.gateway.get_provider_display(),
        "status": WalletTopUp.Status.EXPIRED if expired else topup.status,
        "created_at": topup.created_at,
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def wallet_detail(request):
    from apps.businesses.models import GalleryPurchase
    wallet, _ = Wallet.objects.get_or_create(user=request.user)
    held = held_amount(wallet)
    return Response({
        "initial_credit": str(wallet.initial_credit), "sandbox_credit": str(wallet.sandbox_credit),
        "available": str(available_balance(wallet, held)), "held": str(held),
        "sandbox_enabled": settings.WALLET_SANDBOX_ENABLED,
        "gateways": [serialize_gateway(item) for item in PaymentGateway.objects.filter(enabled=True)]
        if settings.WALLET_SANDBOX_ENABLED else [],
        "topups": [serialize_topup(item) for item in wallet.topups.select_related("gateway")[:15]],
        "purchases": [{'id': p.pk, 'kind': p.kind, 'tier': p.tier, 'term_months': p.plan.term_months, 'amount': str(p.amount), 'created_at': p.created_at} for p in GalleryPurchase.objects.filter(user=request.user).select_related('plan').order_by('-id')[:15]],
    })


class TopUpInput(serializers.Serializer):
    amount = serializers.IntegerField(min_value=1_000, max_value=TOPUP_LIMIT)
    provider = serializers.ChoiceField(choices=PaymentGateway.Provider.values, required=False)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def start_topup(request):
    if not settings.WALLET_SANDBOX_ENABLED:
        return Response({"detail": "شارژ آزمایشی در این محیط غیرفعال است."}, status=503)
    form = TopUpInput(data=request.data)
    form.is_valid(raise_exception=True)
    try:
        request_id = UUID(request.headers.get("Idempotency-Key", ""))
    except ValueError:
        return Response({"detail": "شناسهٔ درخواست نامعتبر است."}, status=400)
    amount = form.validated_data["amount"]
    provider = form.validated_data.get("provider")
    with transaction.atomic():
        wallet = lock_wallet(request.user)
        prior = wallet.topups.filter(request_id=request_id).first()
        if prior:
            if prior.amount != amount or (provider and prior.gateway_id != provider):
                return Response({"detail": "این درخواست برای شارژ دیگری استفاده شده است."}, status=409)
            return Response(serialize_topup(prior))
        gateways = PaymentGateway.objects.filter(enabled=True)
        if provider:
            gateways = gateways.filter(provider=provider)
        gateway = gateways.first()
        if not gateway:
            return Response({"detail": "درگاه آزمایشی فعال در دسترس نیست."}, status=503)
        topup = WalletTopUp.objects.create(
            wallet=wallet, gateway=gateway, amount=amount, request_id=request_id,
        )
    return Response(serialize_topup(topup), status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def finish_topup(request, pk):
    if not settings.WALLET_SANDBOX_ENABLED:
        return Response({"detail": "شارژ آزمایشی در این محیط غیرفعال است."}, status=503)
    outcome = request.data.get("outcome")
    if outcome not in ("success", "cancel"):
        return Response({"detail": "نتیجهٔ آزمایشی نامعتبر است."}, status=400)
    with transaction.atomic():
        wallet = lock_wallet(request.user)
        topup = get_object_or_404(wallet.topups.select_related("gateway"), pk=pk)
        if topup.status != WalletTopUp.Status.PENDING:
            return Response(serialize_topup(topup))
        now = timezone.now()
        if now >= topup.created_at + SANDBOX_LIFETIME:
            topup.status = WalletTopUp.Status.EXPIRED
        elif outcome == "success":
            topup.status = WalletTopUp.Status.SUCCEEDED
            Wallet.objects.filter(pk=wallet.pk).update(sandbox_credit=F("sandbox_credit") + topup.amount)
        else:
            topup.status = WalletTopUp.Status.CANCELLED
        topup.finished_at = now
        topup.save(update_fields=("status", "finished_at"))
    return Response(serialize_topup(topup))


class GatewayInput(serializers.Serializer):
    enabled = serializers.BooleanField()
    priority = serializers.IntegerField(min_value=1, max_value=999)


@api_view(["GET", "PATCH"])
@permission_classes([IsAdminUser])
def gateway_settings(request):
    if request.method == "PATCH":
        provider = request.data.get("provider")
        gateway = get_object_or_404(PaymentGateway, pk=provider)
        form = GatewayInput(data=request.data)
        form.is_valid(raise_exception=True)
        PaymentGateway.objects.filter(pk=gateway.pk).update(**form.validated_data)
    return Response({
        "sandbox_enabled": settings.WALLET_SANDBOX_ENABLED,
        "gateways": [serialize_gateway(item) for item in PaymentGateway.objects.all()],
    })
