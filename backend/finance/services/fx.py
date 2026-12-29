from __future__ import annotations

from datetime import date
from decimal import Decimal

from finance.models import Account, Currency, FxRate, Goal, Transaction, TransactionType
from finance.services.money import to_decimal


class FxRateUnavailableError(ValueError):
    """Raised when a USD/COP reference rate is required but none is stored."""


def get_reference_rate(pair: str = "USD/COP") -> Decimal:
    """Return the active manual override FX rate if present, otherwise the latest stored rate."""
    override = (
        FxRate.objects.filter(pair=pair, is_manual_override=True)
        .order_by("-observed_at", "-id")
        .first()
    )
    if override is not None:
        return override.rate

    latest = FxRate.objects.filter(pair=pair).order_by("-observed_at", "-id").first()
    if latest is None:
        raise FxRateUnavailableError(f"No stored FX rate available for pair {pair}.")
    return latest.rate


def resolve_cop_equivalent(txn: Transaction, reference_rate: Decimal) -> Decimal:
    """Compute exact COP equivalent using locked transaction FX rate or reference fallback."""
    if txn.currency == Currency.COP:
        return txn.amount
    rate = txn.fx_rate if txn.fx_rate is not None else reference_rate
    return txn.amount * rate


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
    txn.full_clean()
    txn.save()
    return txn
