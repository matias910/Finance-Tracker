from __future__ import annotations

import calendar
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from django.db.models import QuerySet, Sum

from finance.models import Account, Currency, FinanceSettings, Transaction, TransactionType
from finance.services.money import ZERO, round_half_up, to_decimal


@dataclass(frozen=True)
class AccountBalanceSummary:
    account_id: int
    name: str
    account_type: str
    currency: str
    opening_balance: Decimal
    current_balance: Decimal
    is_available: bool
    include_in_net_worth: bool


@dataclass(frozen=True)
class CurrentPosition:
    cop_total: Decimal
    usd_total: Decimal
    usd_value_cop: Decimal
    net_worth_cop: Decimal
    available_cop: Decimal
    net_worth_floor_cop: Decimal
    buffer_cop: Decimal
    floor_status: str
    reference_rate: Decimal


@dataclass(frozen=True)
class MonthlyNetWorthPoint:
    year: int
    month: int
    label: str
    month_end: date
    cop_total: Decimal
    usd_total: Decimal
    net_worth_cop: Decimal


def compute_account_balances(as_of_date: date | None = None) -> dict[int, Decimal]:
    """Return exact balance per Account.id from opening balance + ledger movements."""
    accounts = list(Account.objects.all())
    balances: dict[int, Decimal] = {acc.id: acc.opening_balance for acc in accounts}

    qs = Transaction.objects.all()
    if as_of_date is not None:
        qs = qs.filter(date__lte=as_of_date)

    outgoing = (
        qs.filter(from_account__isnull=False)
        .values("from_account_id")
        .annotate(total=Sum("amount"))
    )
    for row in outgoing:
        balances[row["from_account_id"]] -= row["total"]

    incoming = (
        qs.filter(to_account__isnull=False).values("to_account_id").annotate(total=Sum("amount"))
    )
    for row in incoming:
        balances[row["to_account_id"]] += row["total"]

    return balances


def get_account_summaries(as_of_date: date | None = None) -> list[AccountBalanceSummary]:
    """Return ordered account summaries with exact current balances."""
    balances = compute_account_balances(as_of_date=as_of_date)
    return [
        AccountBalanceSummary(
            account_id=acc.id,
            name=acc.name,
            account_type=acc.account_type,
            currency=acc.currency,
            opening_balance=acc.opening_balance,
            current_balance=balances[acc.id],
            is_available=acc.is_available,
            include_in_net_worth=acc.include_in_net_worth,
        )
        for acc in Account.objects.all()
    ]


def compute_current_position(
    reference_rate: Decimal,
    as_of_date: date | None = None,
) -> CurrentPosition:
    """Compute COP/USD totals, Net Worth, Available COP, Floor, Buffer, and Status."""
    summaries = get_account_summaries(as_of_date=as_of_date)

    cop_total = sum(
        (
            s.current_balance
            for s in summaries
            if s.currency == Currency.COP and s.include_in_net_worth
        ),
        ZERO,
    )
    usd_total = sum(
        (
            s.current_balance
            for s in summaries
            if s.currency == Currency.USD and s.include_in_net_worth
        ),
        ZERO,
    )
    available_cop = sum(
        (s.current_balance for s in summaries if s.currency == Currency.COP and s.is_available),
        ZERO,
    )

    usd_value_cop = usd_total * reference_rate
    net_worth_cop = cop_total + usd_value_cop

    floor_cop = FinanceSettings.get_solo().net_worth_floor_cop
    buffer_cop = net_worth_cop - floor_cop
    floor_status = "SAFE" if buffer_cop >= ZERO else "WARNING"

    return CurrentPosition(
        cop_total=cop_total,
        usd_total=usd_total,
        usd_value_cop=usd_value_cop,
        net_worth_cop=net_worth_cop,
        available_cop=available_cop,
        net_worth_floor_cop=floor_cop,
        buffer_cop=buffer_cop,
        floor_status=floor_status,
        reference_rate=reference_rate,
    )


def compute_net_worth_evolution(reference_rate: Decimal) -> list[MonthlyNetWorthPoint]:
    """Compute month-end Net Worth series, valuing USD balances at reference_rate."""
    dates = list(Transaction.objects.order_by("date").values_list("date", flat=True))
    if not dates:
        return []

    first_date = dates[0]
    last_date = dates[-1]

    points: list[MonthlyNetWorthPoint] = []
    year, month = first_date.year, first_date.month
    while (year, month) <= (last_date.year, last_date.month):
        last_day = calendar.monthrange(year, month)[1]
        month_end = date(year, month, last_day)
        pos = compute_current_position(reference_rate=reference_rate, as_of_date=month_end)
        points.append(
            MonthlyNetWorthPoint(
                year=year,
                month=month,
                label=month_end.strftime("%b %Y"),
                month_end=month_end,
                cop_total=pos.cop_total,
                usd_total=pos.usd_total,
                net_worth_cop=pos.net_worth_cop,
            )
        )
        if month == 12:
            year += 1
            month = 1
        else:
            month += 1

    return points


def compute_daily_summaries(
    queryset: QuerySet[Transaction],
    target_dates: Iterable[date],
) -> dict[str, dict[str, str | None]]:
    """Compute exact native-currency daily cashflow net balances across the full filtered queryset.

    - Strictly includes ``Income`` (+amount) and ``Expense`` (-amount).
    - Strictly excludes ``Transfer`` (including linked FX legs), ``Lend``, and ``Return``.
    - Clears queryset ordering before grouping so ``id`` never leaks into SQL ``GROUP BY``.
    - Returns ``YYYY-MM-DD`` -> ``{"cop_net": str | None, "usd_net": str | None}``.
    """
    unique_dates = sorted(set(target_dates))
    if not unique_dates:
        return {}

    cop_totals: dict[date, Decimal] = {d: ZERO for d in unique_dates}
    usd_totals: dict[date, Decimal] = {d: ZERO for d in unique_dates}
    has_cop: dict[date, bool] = {d: False for d in unique_dates}
    has_usd: dict[date, bool] = {d: False for d in unique_dates}

    grouped_rows = (
        queryset.filter(
            date__in=unique_dates,
            transaction_type__in=[TransactionType.INCOME, TransactionType.EXPENSE],
        )
        .order_by()
        .values("date", "currency", "transaction_type")
        .annotate(total=Sum("amount"))
    )

    for row in grouped_rows:
        row_date: date = row["date"]
        row_currency: str = row["currency"]
        row_type: str = row["transaction_type"]
        raw_total = row["total"]
        if raw_total is None:
            continue
        amount = to_decimal(raw_total)
        signed = amount if row_type == TransactionType.INCOME else -amount

        if row_currency == Currency.COP:
            cop_totals[row_date] += signed
            has_cop[row_date] = True
        elif row_currency == Currency.USD:
            usd_totals[row_date] += signed
            has_usd[row_date] = True

    summaries: dict[str, dict[str, str | None]] = {}
    for d in unique_dates:
        summaries[d.isoformat()] = {
            "cop_net": str(round_half_up(cop_totals[d], places=2)) if has_cop[d] else None,
            "usd_net": str(round_half_up(usd_totals[d], places=2)) if has_usd[d] else None,
        }
    return summaries
