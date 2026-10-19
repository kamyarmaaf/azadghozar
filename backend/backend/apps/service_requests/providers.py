"""Extension point for future official providers. Never returns synthetic results.

Implement a provider per official contract (authentication, timeout, signature,
consent and error mapping), then register it here after integration tests.
Credentials belong in deployment secrets, never in browser configuration.
Payment integration is intentionally outside this module.
"""
from typing import Protocol


class ProviderUnavailable(Exception):
    pass


class OfficialProvider(Protocol):
    def submit(self, *, request_id: str, consent_reference: str) -> str: ...
    def status(self, *, external_reference: str) -> dict: ...


def get_provider(service: str) -> OfficialProvider:
    raise ProviderUnavailable("سرویس رسمی هنوز پیکربندی نشده است.")


def capabilities():
    return {name: {"enabled": False, "status": "not_configured"}
            for name in ("plate_lookup", "traffic_fines", "document_verification", "insurance")}
