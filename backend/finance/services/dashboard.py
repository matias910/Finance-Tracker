from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from django.utils import timezone

from finance.models import Transaction, TransactionType
from finance.services.fx import FxRateSnapshot, resolve_cop_equivalent
from finance.services.goals import GoalMetrics, get_dashboard_goals
from finance.services.ledger import (
    CurrentPosition,
    MonthlyNetWorthPoint,
    compute_current_position,
    compute_net_worth_evolution,
)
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


@dataclass(frozen=True)
class DashboardReport:
    period_preset: str
    start_date: date | None
    end_date: date | None
    fx: FxRateSnapshot
    current_position: CurrentPosition
    cop_share_pct: Decimal
    usd_share_pct: Decimal
    spending_by_category: list[CategoryBreakdownRow]
    income_by_category: list[CategoryBreakdownRow]
    net_worth_evolution: list[MonthlyNetWorthPoint]
    monthly_overview: list[MonthlyOverviewRow]
    period_cash_flow: PeriodCashFlow
    active_goals: list[GoalMetrics]
    health_status: str
    failing_check_count: int
    missing_fx_usd_count: int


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
    if normalized in ("last_month", "last month"):
        if today.month == 1:
            year, month = today.year - 1, 12
        else:
            year, month = today.year, today.month - 1
        last_day = calendar.monthrange(year, month)[1]
        return date(year, month, 1), date(year, month, last_day)
    if normalized in ("ytd", "year_to_date", "year to date"):
        return date(today.year, 1, 1), today
    if normalized in ("all_time", "all time"):
        return None, None
    if normalized == "custom":
        if custom_start is not None and custom_end is not None and custom_start > custom_end:
            raise ValueError("start_date cannot be after end_date.")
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


def build_dashboard_report(
    *,
    fx_snapshot: FxRateSnapshot,
    period_preset: str = "this_month",
    as_of_date: date | None = None,
    custom_start: date | None = None,
    custom_end: date | None = None,
) -> DashboardReport:
    """Assemble the complete 3x3 Dashboard payload from authoritative domain services."""
    from finance.services.integrity import run_integrity_checks

    start_date, end_date = resolve_period_bounds(
        period_preset,
        as_of_date=as_of_date,
        custom_start=custom_start,
        custom_end=custom_end,
    )
    ref_rate = fx_snapshot.rate
    position = compute_current_position(reference_rate=ref_rate, as_of_date=as_of_date)

    # COP / USD share for the Current Position micro-bar
    cop_positive = max(ZERO, position.cop_total)
    usd_positive = max(ZERO, position.usd_value_cop)
    positive_total = cop_positive + usd_positive
    if positive_total > ZERO:
        cop_share_pct = round_half_up((cop_positive / positive_total) * HUNDRED, places=2)
        usd_share_pct = round_half_up(HUNDRED - cop_share_pct, places=2)
    else:
        cop_share_pct = ZERO
        usd_share_pct = ZERO

    spending_by_category = compute_category_breakdown(
        TransactionType.EXPENSE,
        ref_rate,
        start_date=start_date,
        end_date=end_date,
    )
    income_by_category = compute_category_breakdown(
        TransactionType.INCOME,
        ref_rate,
        start_date=start_date,
        end_date=end_date,
    )
    net_worth_evolution = compute_net_worth_evolution(reference_rate=ref_rate)
    monthly_overview = compute_monthly_overview(reference_rate=ref_rate)
    period_cash_flow = compute_period_cash_flow(
        reference_rate=ref_rate,
        start_date=start_date,
        end_date=end_date,
    )
    active_goals = get_dashboard_goals(reference_rate=ref_rate, as_of_date=as_of_date)
    health = run_integrity_checks(reference_rate=ref_rate)
    failing_count = sum(1 for c in health.checks if not c.passed)
    if not health.expense_category_reconciliation_ok:
        failing_count += 1
    if not health.income_category_reconciliation_ok:
        failing_count += 1

    return DashboardReport(
        period_preset=period_preset.strip().lower().replace(" ", "_"),
        start_date=start_date,
        end_date=end_date,
        fx=fx_snapshot,
        current_position=position,
        cop_share_pct=cop_share_pct,
        usd_share_pct=usd_share_pct,
        spending_by_category=spending_by_category,
        income_by_category=income_by_category,
        net_worth_evolution=net_worth_evolution,
        monthly_overview=monthly_overview,
        period_cash_flow=period_cash_flow,
        active_goals=active_goals,
        health_status=health.status,
        failing_check_count=failing_count,
        missing_fx_usd_count=health.missing_fx_usd_count,
    )
