from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from django.utils import timezone

from finance.models import Transaction, TransactionType
from finance.services.fx import resolve_cop_equivalent
from finance.services.money import HUNDRED, ZERO, round_half_up


@dataclass(frozen=True)
class PeriodCashFlow:
    start_date: date | None
    end_date: date | None
    income_cop: Decimal
    expenses_cop: Decimal
    period_savings_cop: Decimal
    savings_rate_pct: Decimal
    transaction_count: int


@dataclass(frozen=True)
class CategoryBreakdownRow:
    category: str
    amount_cop: Decimal
    pct: Decimal


@dataclass(frozen=True)
class MonthlyOverviewRow:
    year: int
    month: int
    label: str
    period_start: date
    period_end: date
    income_cop: Decimal
    expenses_cop: Decimal


def resolve_period_bounds(
    preset: str,
    *,
    as_of_date: date | None = None,
    custom_start: date | None = None,
    custom_end: date | None = None,
) -> tuple[date | None, date | None]:
    """Resolve Dashboard period selector bounds deterministically."""
    today = as_of_date or timezone.localdate()
    normalized = preset.strip().lower()

    if normalized in ("this_month", "this month"):
        last_day = calendar.monthrange(today.year, today.month)[1]
        return date(today.year, today.month, 1), date(today.year, today.month, last_day)
    if normalized in ("all_time", "all time"):
        return None, None
    if normalized == "custom":
        return custom_start, custom_end
    raise ValueError(f"Unsupported period preset: {preset}")


def _filter_period(start_date: date | None, end_date: date | None):
    qs = Transaction.objects.all()
    if start_date is not None:
        qs = qs.filter(date__gte=start_date)
    if end_date is not None:
        qs = qs.filter(date__lte=end_date)
    return qs


def compute_period_cash_flow(
    reference_rate: Decimal,
    *,
    start_date: date | None = None,
    end_date: date | None = None,
) -> PeriodCashFlow:
    """Compute Income, Expenses, Period Savings, Savings Rate, and Transaction count."""
    txns = list(_filter_period(start_date, end_date))
    income_cop = ZERO
    expenses_cop = ZERO

    for txn in txns:
        if txn.transaction_type == TransactionType.INCOME:
            income_cop += resolve_cop_equivalent(txn, reference_rate)
        elif txn.transaction_type == TransactionType.EXPENSE:
            expenses_cop += resolve_cop_equivalent(txn, reference_rate)

    period_savings = income_cop - expenses_cop
    if income_cop > ZERO:
        savings_rate_pct = round_half_up((period_savings / income_cop) * HUNDRED, places=2)
    else:
        savings_rate_pct = ZERO

    return PeriodCashFlow(
        start_date=start_date,
        end_date=end_date,
        income_cop=income_cop,
        expenses_cop=expenses_cop,
        period_savings_cop=period_savings,
        savings_rate_pct=savings_rate_pct,
        transaction_count=len(txns),
    )


def compute_category_breakdown(
    transaction_type: str | TransactionType,
    reference_rate: Decimal,
    *,
    start_date: date | None = None,
    end_date: date | None = None,
) -> list[CategoryBreakdownRow]:
    """Compute category totals (including $0 historical categories) and share %."""
    all_categories = sorted(
        set(
            Transaction.objects.filter(transaction_type=transaction_type)
            .exclude(category="")
            .values_list("category", flat=True)
        )
    )
    totals: dict[str, Decimal] = {cat: ZERO for cat in all_categories}

    period_txns = _filter_period(start_date, end_date).filter(transaction_type=transaction_type)
    for txn in period_txns:
        cat = txn.category or "Uncategorized"
        if cat not in totals:
            totals[cat] = ZERO
        totals[cat] += resolve_cop_equivalent(txn, reference_rate)

    grand_total = sum(totals.values(), ZERO)
    rows: list[CategoryBreakdownRow] = []
    for cat, amt in totals.items():
        pct = round_half_up((amt / grand_total) * HUNDRED, places=2) if grand_total > ZERO else ZERO
        rows.append(CategoryBreakdownRow(category=cat, amount_cop=amt, pct=pct))
    return rows


def compute_monthly_overview(reference_rate: Decimal) -> list[MonthlyOverviewRow]:
    """Compute monthly Income and Expenses totals across all months present in the ledger."""
    txns = list(Transaction.objects.order_by("date", "id"))
    if not txns:
        return []

    monthly_income: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
    monthly_expenses: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)

    for txn in txns:
        key = (txn.date.year, txn.date.month)
        if txn.transaction_type == TransactionType.INCOME:
            monthly_income[key] += resolve_cop_equivalent(txn, reference_rate)
        elif txn.transaction_type == TransactionType.EXPENSE:
            monthly_expenses[key] += resolve_cop_equivalent(txn, reference_rate)

    first_date = txns[0].date
    last_date = txns[-1].date

    rows: list[MonthlyOverviewRow] = []
    year, month = first_date.year, first_date.month
    while (year, month) <= (last_date.year, last_date.month):
        last_day = calendar.monthrange(year, month)[1]
        p_start = date(year, month, 1)
        p_end = date(year, month, last_day)
        key = (year, month)
        rows.append(
            MonthlyOverviewRow(
                year=year,
                month=month,
                label=p_start.strftime("%b %Y"),
                period_start=p_start,
                period_end=p_end,
                income_cop=monthly_income[key],
                expenses_cop=monthly_expenses[key],
            )
        )
        if month == 12:
            year += 1
            month = 1
        else:
            month += 1

    return rows
