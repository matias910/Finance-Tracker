from __future__ import annotations

import json
import logging
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction as db_transaction
from django.utils import timezone

from finance.models import (
    Account,
    Currency,
    FxRate,
    FxRateSource,
    Goal,
    Transaction,
    TransactionType,
)
from finance.services.money import TWO_PLACES, ZERO, round_half_up, to_decimal

logger = logging.getLogger(__name__)

_FX_ID_PATTERN = re.compile(r"^FX-(\d+)$", re.IGNORECASE)


class FxRateUnavailableError(ValueError):
    """Raised when a USD/COP reference rate is required but none is stored."""


class FxProviderError(RuntimeError):
    """Raised when an external FX provider request fails or returns invalid data."""


@dataclass(frozen=True)
class FxRateSnapshot:
    pair: str
    rate: Decimal
    observed_at: datetime
    source: str
    is_manual_override: bool
    is_stale: bool
    ttl_seconds: int
    last_error: str | None = None


def _get_ttl_seconds() -> int:
    hours = int(getattr(settings, "FX_CACHE_TTL_HOURS", 4))
    return max(1, hours) * 3600


def _get_http_timeout() -> int:
    return int(getattr(settings, "FX_HTTP_TIMEOUT_SECONDS", 5))


def _snapshot_from_model(
    obj: FxRate,
    *,
    is_stale: bool,
    last_error: str | None = None,
) -> FxRateSnapshot:
    return FxRateSnapshot(
        pair=obj.pair,
        rate=obj.rate,
        observed_at=obj.observed_at,
        source=obj.source,
        is_manual_override=obj.is_manual_override,
        is_stale=is_stale,
        ttl_seconds=_get_ttl_seconds(),
        last_error=last_error,
    )


def get_reference_rate(pair: str = "USD/COP") -> Decimal:
    """Return the active manual override FX rate if present, otherwise the latest active rate."""
    override = (
        FxRate.objects.filter(pair=pair, is_active=True, is_manual_override=True)
        .order_by("-observed_at", "-id")
        .first()
    )
    if override is not None:
        return override.rate

    latest = (
        FxRate.objects.filter(pair=pair, is_active=True).order_by("-observed_at", "-id").first()
    )
    if latest is None:
        raise FxRateUnavailableError(f"No stored FX rate available for pair {pair}.")
    return latest.rate


def _fetch_json_decimal(url: str, *, timeout: int | None = None) -> object:
    """Fetch a JSON endpoint using stdlib urllib and parse numbers as exact Decimals."""
    effective_timeout = _get_http_timeout() if timeout is None else timeout
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "FinanceTracker/1.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=effective_timeout) as response:
            status = getattr(response, "status", 200)
            if status != 200:
                raise FxProviderError(f"HTTP {status}")
            raw_body = response.read().decode("utf-8")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise FxProviderError(type(exc).__name__) from exc

    try:
        return json.loads(raw_body, parse_float=Decimal)
    except (json.JSONDecodeError, InvalidOperation, ValueError) as exc:
        raise FxProviderError("InvalidJSON") from exc


def fetch_open_er_api_rate(*, timeout: int | None = None) -> tuple[Decimal, datetime]:
    """Fetch USD/COP market rate from open.er-api.com as an exact Decimal."""
    url = getattr(settings, "FX_PRIMARY_URL", "https://open.er-api.com/v6/latest/USD")
    payload = _fetch_json_decimal(url, timeout=timeout)
    if not isinstance(payload, dict) or payload.get("result") != "success":
        raise FxProviderError("InvalidPayload")
    rates = payload.get("rates")
    if not isinstance(rates, dict) or "COP" not in rates:
        raise FxProviderError("MissingCopRate")
    try:
        rate = round_half_up(to_decimal(rates["COP"]), places=6)
    except (TypeError, InvalidOperation, ValueError) as exc:
        raise FxProviderError("InvalidRateValue") from exc
    if rate <= ZERO:
        raise FxProviderError("NonPositiveRate")
    return rate, timezone.now()


def fetch_datos_gov_trm_rate(*, timeout: int | None = None) -> tuple[Decimal, datetime]:
    """Fetch Colombia official USD/COP TRM from datos.gov.co as an exact Decimal."""
    url = getattr(
        settings,
        "FX_FALLBACK_URL",
        "https://www.datos.gov.co/resource/32sa-8ii3.json?$order=vigenciadesde%20DESC&$limit=1",
    )
    payload = _fetch_json_decimal(url, timeout=timeout)
    if not isinstance(payload, list) or not payload or not isinstance(payload[0], dict):
        raise FxProviderError("InvalidPayload")
    raw_valor = payload[0].get("valor")
    if raw_valor is None:
        raise FxProviderError("MissingTrmValor")
    try:
        rate = round_half_up(to_decimal(raw_valor), places=6)
    except (TypeError, InvalidOperation, ValueError) as exc:
        raise FxProviderError("InvalidRateValue") from exc
    if rate <= ZERO:
        raise FxProviderError("NonPositiveRate")
    return rate, timezone.now()


def refresh_live_fx_rate(pair: str = "USD/COP") -> FxRateSnapshot:
    """Bypass TTL and fetch a fresh USD/COP rate (primary -> fallback -> cached stale)."""
    if pair != "USD/COP":
        raise FxRateUnavailableError(f"Unsupported FX pair: {pair}")

    providers = (
        (FxRateSource.OPEN_ER_API, fetch_open_er_api_rate),
        (FxRateSource.DATOS_GOV_TRM, fetch_datos_gov_trm_rate),
    )

    last_error: str | None = None
    stored_market: FxRate | None = None

    for source, fetcher in providers:
        try:
            rate, observed_at = fetcher()
            stored_market = FxRate.objects.create(
                pair=pair,
                rate=rate,
                observed_at=observed_at,
                source=source,
                is_manual_override=False,
                is_active=True,
            )
            break
        except FxProviderError as exc:
            last_error = f"{source}:{exc}"
            logger.warning("FX provider %s failed (%s)", source, exc)

    active_override = (
        FxRate.objects.filter(pair=pair, is_active=True, is_manual_override=True)
        .order_by("-observed_at", "-id")
        .first()
    )
    if active_override is not None:
        return _snapshot_from_model(active_override, is_stale=False)

    if stored_market is not None:
        return _snapshot_from_model(stored_market, is_stale=False)

    fallback = (
        FxRate.objects.filter(pair=pair, is_active=True).order_by("-observed_at", "-id").first()
    )
    if fallback is not None:
        return _snapshot_from_model(
            fallback,
            is_stale=True,
            last_error=last_error or "FX providers unavailable",
        )

    raise FxRateUnavailableError(f"Unable to fetch or locate stored FX rate for {pair}.")


def resolve_live_fx_rate(
    pair: str = "USD/COP",
    *,
    allow_refresh: bool = True,
) -> FxRateSnapshot:
    """Resolve current USD/COP rate honoring manual override and 4-hour PostgreSQL cache TTL."""
    active_override = (
        FxRate.objects.filter(pair=pair, is_active=True, is_manual_override=True)
        .order_by("-observed_at", "-id")
        .first()
    )
    if active_override is not None:
        return _snapshot_from_model(active_override, is_stale=False)

    ttl_seconds = _get_ttl_seconds()
    latest = (
        FxRate.objects.filter(pair=pair, is_active=True).order_by("-observed_at", "-id").first()
    )
    if latest is not None:
        age_seconds = (timezone.now() - latest.observed_at).total_seconds()
        if age_seconds <= ttl_seconds:
            return _snapshot_from_model(latest, is_stale=False)

    if allow_refresh:
        return refresh_live_fx_rate(pair=pair)

    if latest is not None:
        return _snapshot_from_model(latest, is_stale=True)

    raise FxRateUnavailableError(f"No stored FX rate available for pair {pair}.")


def set_manual_fx_override(
    rate: Decimal | int | str,
    pair: str = "USD/COP",
) -> FxRateSnapshot:
    """Set an explicit manual USD/COP valuation override (deactivating any prior override)."""
    exact_rate = round_half_up(to_decimal(rate), places=6)
    if exact_rate <= ZERO:
        raise ValidationError({"rate": "FX rate must be greater than zero."})

    with db_transaction.atomic():
        FxRate.objects.filter(pair=pair, is_manual_override=True, is_active=True).update(
            is_active=False
        )
        override = FxRate.objects.create(
            pair=pair,
            rate=exact_rate,
            observed_at=timezone.now(),
            source=FxRateSource.MANUAL,
            is_manual_override=True,
            is_active=True,
        )
    return _snapshot_from_model(override, is_stale=False)


def clear_manual_fx_override(
    pair: str = "USD/COP",
    *,
    allow_refresh: bool = True,
) -> FxRateSnapshot:
    """Deactivate any active manual override and revert to the live/cached market rate."""
    from finance.services.sync import bump_sync_version

    updated = FxRate.objects.filter(pair=pair, is_manual_override=True, is_active=True).update(
        is_active=False
    )
    if updated > 0:
        bump_sync_version()
    return resolve_live_fx_rate(pair=pair, allow_refresh=allow_refresh)


def resolve_cop_equivalent(txn: Transaction, reference_rate: Decimal) -> Decimal:
    """Compute exact COP equivalent using locked transaction FX rate or reference fallback."""
    if txn.currency == Currency.COP:
        return txn.amount
    rate = txn.fx_rate if txn.fx_rate is not None else reference_rate
    return txn.amount * rate


def validate_transaction_domain_rules(txn: Transaction) -> None:
    """Validate accounting invariants before persisting a Transaction."""
    errors: dict[str, list[str]] = {}

    if txn.amount is None or txn.amount <= ZERO:
        errors.setdefault("amount", []).append("Amount must be greater than zero.")

    if txn.fx_rate is not None and txn.fx_rate <= ZERO:
        errors.setdefault("fx_rate", []).append("FX rate must be greater than zero.")

    if txn.from_account is not None and txn.from_account.currency != txn.currency:
        errors.setdefault("from_account", []).append(
            f"Account currency ({txn.from_account.currency}) must match transaction currency "
            f"({txn.currency})."
        )

    if txn.to_account is not None and txn.to_account.currency != txn.currency:
        errors.setdefault("to_account", []).append(
            f"Account currency ({txn.to_account.currency}) must match transaction currency "
            f"({txn.currency})."
        )

    if (
        txn.from_account_id is not None
        and txn.to_account_id is not None
        and txn.from_account_id == txn.to_account_id
    ):
        errors.setdefault("to_account", []).append("Self-transfers are not allowed.")

    if txn.transaction_type == TransactionType.EXPENSE:
        if txn.from_account is None or txn.to_account is not None:
            errors.setdefault("from_account", []).append(
                "Expense transactions require from_account and no to_account."
            )
        if not txn.category.strip():
            errors.setdefault("category", []).append("Category is required for Expense.")
    elif txn.transaction_type == TransactionType.INCOME:
        if txn.to_account is None or txn.from_account is not None:
            errors.setdefault("to_account", []).append(
                "Income transactions require to_account and no from_account."
            )
        if not txn.category.strip():
            errors.setdefault("category", []).append("Category is required for Income.")
    elif txn.transaction_type in (TransactionType.LEND, TransactionType.RETURN):
        if txn.from_account is None or txn.to_account is None:
            errors.setdefault("transaction_type", []).append(
                f"{txn.transaction_type} transactions require both from_account and to_account."
            )
    elif txn.transaction_type == TransactionType.TRANSFER:
        has_from = txn.from_account is not None
        has_to = txn.to_account is not None
        is_valid_transfer = (has_from and has_to) or (
            (has_from ^ has_to) and bool(txn.transfer_id.strip())
        )
        if not is_valid_transfer:
            errors.setdefault("transaction_type", []).append(
                "Transfer requires both accounts, or one account with a non-empty transfer_id."
            )

    if errors:
        raise ValidationError(errors)


def create_transaction(
    *,
    txn_date: date,
    transaction_type: str | TransactionType,
    amount: Decimal | int | str,
    currency: str | Currency,
    from_account: Account | None = None,
    to_account: Account | None = None,
    category: str = "",
    description: str = "",
    goal: Goal | None = None,
    fx_rate: Decimal | int | str | None = None,
    transfer_id: str = "",
    auto_lock_fx: bool = True,
    validate_domain: bool = False,
) -> Transaction:
    """Create a validated Transaction.

    Per ADR-001 Decision #2, any new USD transaction created in the app auto-fetches
    and locks the current live/reference USD/COP rate by default unless the caller
    explicitly supplies a rate or disables auto_lock_fx.
    """
    exact_amount = to_decimal(amount)
    locked_fx: Decimal | None = to_decimal(fx_rate) if fx_rate is not None else None

    if currency == Currency.USD and locked_fx is None and auto_lock_fx:
        locked_fx = get_reference_rate()

    txn = Transaction(
        date=txn_date,
        transaction_type=transaction_type,
        from_account=from_account,
        to_account=to_account,
        category=category.strip(),
        description=description.strip(),
        amount=exact_amount,
        currency=currency,
        goal=goal,
        fx_rate=locked_fx,
        transfer_id=transfer_id.strip(),
    )
    if validate_domain:
        validate_transaction_domain_rules(txn)
    txn.full_clean()
    txn.save()
    return txn


def update_transaction(txn: Transaction, updates: dict[str, object]) -> Transaction:
    """Update an existing Transaction while preserving locked historical FX unless changed."""
    for field_name in (
        "date",
        "transaction_type",
        "from_account",
        "to_account",
        "category",
        "description",
        "amount",
        "currency",
        "goal",
        "fx_rate",
        "transfer_id",
    ):
        if field_name not in updates:
            continue
        value = updates[field_name]
        if field_name in ("amount", "fx_rate") and value is not None:
            value = to_decimal(value)  # type: ignore[arg-type]
        elif field_name in ("category", "description", "transfer_id") and isinstance(value, str):
            value = value.strip()
        setattr(txn, field_name, value)

    validate_transaction_domain_rules(txn)
    txn.full_clean()
    txn.save()
    return txn


def _next_fx_transfer_id() -> str:
    max_num = 0
    for tid in Transaction.objects.exclude(transfer_id="").values_list("transfer_id", flat=True):
        match = _FX_ID_PATTERN.match(tid.strip())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"FX-{max_num + 1:03d}"


def create_fx_transfer_pair(
    *,
    txn_date: date,
    from_account: Account,
    to_account: Account,
    from_amount: Decimal | int | str,
    to_amount: Decimal | int | str,
    fx_rate: Decimal | int | str,
    description: str = "",
    goal: Goal | None = None,
    transfer_id: str = "",
) -> tuple[Transaction, Transaction]:
    """Atomically create a coherent two-leg COP<->USD conversion transfer pair.

    Tags any optional Goal on only the incoming leg so FX-pair duplicate goal allocation
    stays clean (Integrity Check #9).
    """
    exact_from = to_decimal(from_amount)
    exact_to = to_decimal(to_amount)
    exact_fx = to_decimal(fx_rate)

    errors: dict[str, list[str]] = {}
    if from_account.id == to_account.id:
        errors.setdefault("to_account", []).append("Source and destination accounts must differ.")
    if from_account.currency == to_account.currency:
        errors.setdefault("to_account", []).append(
            "FX transfer requires opposite account currencies (COP and USD)."
        )
    if exact_from <= ZERO:
        errors.setdefault("from_amount", []).append("from_amount must be greater than zero.")
    if exact_to <= ZERO:
        errors.setdefault("to_amount", []).append("to_amount must be greater than zero.")
    if exact_fx <= ZERO:
        errors.setdefault("fx_rate", []).append("fx_rate must be greater than zero.")
    if errors:
        raise ValidationError(errors)

    cop_amount = exact_from if from_account.currency == Currency.COP else exact_to
    usd_amount = exact_from if from_account.currency == Currency.USD else exact_to
    expected_cop = usd_amount * exact_fx
    if abs(cop_amount - expected_cop) > TWO_PLACES:
        raise ValidationError(
            {
                "fx_rate": (
                    "COP amount and USD amount * fx_rate differ by more than 0.01 COP. "
                    "Verify amounts and FX rate."
                )
            }
        )

    with db_transaction.atomic():
        resolved_tid = transfer_id.strip() or _next_fx_transfer_id()
        if Transaction.objects.filter(transfer_id=resolved_tid).exists():
            raise ValidationError({"transfer_id": f"Transfer ID '{resolved_tid}' already exists."})

        outgoing = create_transaction(
            txn_date=txn_date,
            transaction_type=TransactionType.TRANSFER,
            from_account=from_account,
            to_account=None,
            category="Transfer",
            description=description,
            amount=exact_from,
            currency=from_account.currency,
            goal=None,
            fx_rate=exact_fx,
            transfer_id=resolved_tid,
            auto_lock_fx=False,
            validate_domain=True,
        )
        incoming = create_transaction(
            txn_date=txn_date,
            transaction_type=TransactionType.TRANSFER,
            from_account=None,
            to_account=to_account,
            category="Transfer",
            description=description,
            amount=exact_to,
            currency=to_account.currency,
            goal=goal,
            fx_rate=exact_fx,
            transfer_id=resolved_tid,
            auto_lock_fx=False,
            validate_domain=True,
        )

    return outgoing, incoming
