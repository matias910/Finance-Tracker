from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone

from finance.models import (
    CategoryCap,
    Currency,
    ScheduledTransaction,
    ScheduledTransactionType,
    Transaction,
    TransactionType,
)
from finance.services.fx import FxRateSnapshot, resolve_cop_equivalent
from finance.services.goals import GoalMetrics, get_dashboard_goals
from finance.services.ledger import (
    CurrentPosition,
    MonthlyNetWorthPoint,
    compute_current_position,
    compute_net_worth_evolution,
)
from finance.services.money import HUNDRED, ZERO, round_half_up
from finance.services.scheduled import compute_upcoming_month_scheduled_expenses


@dataclass(frozen=True)
class PeriodCashFlow:
    start_date: date | None
    end_date: date | None
    income_cop: Decimal
    expenses_cop: Decimal
    period_savings_cop: Decimal
    savings_rate_pct: Decimal
    saved_share_pct: Decimal
    spent_share_pct: Decimal
    transaction_count: int


@dataclass(frozen=True)
class CategoryBreakdownRow:
    category: str
    amount_cop: Decimal
    pct: Decimal
    cap_limit_cop: Decimal | None = None
    cap_pct: Decimal | None = None
    cap_remaining_cop: Decimal | None = None
    cap_status: str | None = None


@dataclass(frozen=True)
class CashReality:
    available_cop: Decimal
    active_goals_reserved_cop: Decimal
    upcoming_scheduled_expenses_cop: Decimal
    upcoming_scheduled_count: int
    uncommitted_cop: Decimal
    active_goals_monthly_pace_cop: Decimal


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
    cash_reality: CashReality
    cop_share_pct: Decimal
    usd_share_pct: Decimal
    spending_by_category: list[CategoryBreakdownRow]
    income_by_category: list[CategoryBreakdownRow]
    net_worth_evolution: list[MonthlyNetWorthPoint]
    overview_granularity: str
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

    if income_cop <= ZERO and expenses_cop <= ZERO:
        saved_share_pct = ZERO
        spent_share_pct = ZERO
    elif income_cop <= ZERO or period_savings <= ZERO:
        saved_share_pct = ZERO
        spent_share_pct = HUNDRED
    else:
        saved_share_pct = round_half_up((period_savings / income_cop) * HUNDRED, places=2)
        spent_share_pct = round_half_up(HUNDRED - saved_share_pct, places=2)

    return PeriodCashFlow(
        start_date=start_date,
        end_date=end_date,
        income_cop=income_cop,
        expenses_cop=expenses_cop,
        period_savings_cop=period_savings,
        savings_rate_pct=savings_rate_pct,
        saved_share_pct=saved_share_pct,
        spent_share_pct=spent_share_pct,
        transaction_count=len(txns),
    )


def get_defined_expense_categories() -> list[str]:
    """Return sorted distinct Expense categories across Transactions and Scheduled rules."""
    txn_cats = (
        Transaction.objects.filter(transaction_type=TransactionType.EXPENSE)
        .exclude(category="")
        .values_list("category", flat=True)
    )
    sched_cats = (
        ScheduledTransaction.objects.filter(transaction_type=ScheduledTransactionType.EXPENSE)
        .exclude(category="")
        .values_list("category", flat=True)
    )
    by_lower: dict[str, str] = {}
    for raw in list(txn_cats) + list(sched_cats):
        trimmed = raw.strip()
        if trimmed and trimmed.lower() not in by_lower:
            by_lower[trimmed.lower()] = trimmed
    return sorted(by_lower.values(), key=lambda s: s.lower())


def _is_single_calendar_month(start_date: date | None, end_date: date | None) -> bool:
    if start_date is None or end_date is None:
        return False
    if start_date.year != end_date.year or start_date.month != end_date.month:
        return False
    if start_date.day != 1:
        return False
    last_day = calendar.monthrange(end_date.year, end_date.month)[1]
    return end_date.day == last_day


def compute_cash_reality(
    *,
    available_cop: Decimal,
    active_goals: list[GoalMetrics],
    reference_rate: Decimal | None,
    as_of_date: date | None = None,
) -> CashReality:
    """Compute honest liquid Uncommitted Cash and informational monthly goal pace."""
    active_goals_reserved_cop = round_half_up(
        sum((goal.liquid_reserved_cop for goal in active_goals), ZERO),
        places=2,
    )
    upcoming_cop, upcoming_count = compute_upcoming_month_scheduled_expenses(
        reference_rate=reference_rate,
        as_of_date=as_of_date,
    )
    uncommitted_cop = round_half_up(
        available_cop - active_goals_reserved_cop - upcoming_cop,
        places=2,
    )

    pace_cop = ZERO
    for goal in active_goals:
        if goal.currency == Currency.USD:
            if reference_rate is not None and reference_rate > ZERO:
                pace_cop += goal.req_monthly * reference_rate
        else:
            pace_cop += goal.req_monthly
    pace_cop = round_half_up(pace_cop, places=2)

    return CashReality(
        available_cop=round_half_up(available_cop, places=2),
        active_goals_reserved_cop=active_goals_reserved_cop,
        upcoming_scheduled_expenses_cop=upcoming_cop,
        upcoming_scheduled_count=upcoming_count,
        uncommitted_cop=uncommitted_cop,
        active_goals_monthly_pace_cop=pace_cop,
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

    caps_by_lower: dict[str, Decimal] = {}
    if transaction_type == TransactionType.EXPENSE and _is_single_calendar_month(
        start_date, end_date
    ):
        caps_by_lower = {
            cap.category.strip().lower(): cap.monthly_limit_cop for cap in CategoryCap.objects.all()
        }

    grand_total = sum(totals.values(), ZERO)
    rows: list[CategoryBreakdownRow] = []
    for cat, amt in totals.items():
        pct = round_half_up((amt / grand_total) * HUNDRED, places=2) if grand_total > ZERO else ZERO
        cap_limit = caps_by_lower.get(cat.strip().lower())
        if cap_limit is not None and cap_limit > ZERO:
            cap_pct = round_half_up((amt / cap_limit) * HUNDRED, places=1)
            cap_remaining = round_half_up(cap_limit - amt, places=2)
            if amt >= cap_limit:
                cap_status = "exceeded"
            elif amt * HUNDRED >= cap_limit * Decimal("80"):
                cap_status = "warning"
            else:
                cap_status = "ok"
        else:
            cap_limit = None
            cap_pct = None
            cap_remaining = None
            cap_status = None

        rows.append(
            CategoryBreakdownRow(
                category=cat,
                amount_cop=amt,
                pct=pct,
                cap_limit_cop=cap_limit,
                cap_pct=cap_pct,
                cap_remaining_cop=cap_remaining,
                cap_status=cap_status,
            )
        )
    return rows


SUPPORTED_OVERVIEW_GRANULARITIES = ("weekly", "monthly", "quarterly", "yearly")


def compute_monthly_overview(
    reference_rate: Decimal,
    *,
    granularity: str = "monthly",
) -> list[MonthlyOverviewRow]:
    """Compute Income and Expenses totals bucketed by weekly, monthly, quarterly, or yearly."""
    normalized = granularity.strip().lower()
    if normalized not in SUPPORTED_OVERVIEW_GRANULARITIES:
        raise ValueError(
            f"Unsupported overview_granularity: {granularity}. "
            f"Expected one of: {', '.join(SUPPORTED_OVERVIEW_GRANULARITIES)}."
        )

    txns = list(Transaction.objects.order_by("date", "id"))
    if not txns:
        return []

    first_date = txns[0].date
    last_date = txns[-1].date

    if normalized == "weekly":
        week_income: dict[date, Decimal] = defaultdict(lambda: ZERO)
        week_expenses: dict[date, Decimal] = defaultdict(lambda: ZERO)
        for txn in txns:
            week_start = txn.date - timedelta(days=txn.date.weekday())
            if txn.transaction_type == TransactionType.INCOME:
                week_income[week_start] += resolve_cop_equivalent(txn, reference_rate)
            elif txn.transaction_type == TransactionType.EXPENSE:
                week_expenses[week_start] += resolve_cop_equivalent(txn, reference_rate)

        rows: list[MonthlyOverviewRow] = []
        cursor = first_date - timedelta(days=first_date.weekday())
        end_cursor = last_date - timedelta(days=last_date.weekday())
        while cursor <= end_cursor:
            p_end = cursor + timedelta(days=6)
            iso = cursor.isocalendar()
            rows.append(
                MonthlyOverviewRow(
                    year=iso.year,
                    month=iso.week,
                    label=cursor.strftime("%b %d"),
                    period_start=cursor,
                    period_end=p_end,
                    income_cop=week_income[cursor],
                    expenses_cop=week_expenses[cursor],
                )
            )
            cursor += timedelta(days=7)
        return rows

    if normalized == "quarterly":
        q_income: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
        q_expenses: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
        for txn in txns:
            q_num = (txn.date.month - 1) // 3 + 1
            key = (txn.date.year, q_num)
            if txn.transaction_type == TransactionType.INCOME:
                q_income[key] += resolve_cop_equivalent(txn, reference_rate)
            elif txn.transaction_type == TransactionType.EXPENSE:
                q_expenses[key] += resolve_cop_equivalent(txn, reference_rate)

        rows = []
        year, q_num = first_date.year, (first_date.month - 1) // 3 + 1
        end_year, end_q = last_date.year, (last_date.month - 1) // 3 + 1
        while (year, q_num) <= (end_year, end_q):
            start_month = (q_num - 1) * 3 + 1
            end_month = q_num * 3
            last_day = calendar.monthrange(year, end_month)[1]
            key = (year, q_num)
            rows.append(
                MonthlyOverviewRow(
                    year=year,
                    month=q_num,
                    label=f"Q{q_num} {year}",
                    period_start=date(year, start_month, 1),
                    period_end=date(year, end_month, last_day),
                    income_cop=q_income[key],
                    expenses_cop=q_expenses[key],
                )
            )
            if q_num == 4:
                year += 1
                q_num = 1
            else:
                q_num += 1
        return rows

    if normalized == "yearly":
        y_income: dict[int, Decimal] = defaultdict(lambda: ZERO)
        y_expenses: dict[int, Decimal] = defaultdict(lambda: ZERO)
        for txn in txns:
            if txn.transaction_type == TransactionType.INCOME:
                y_income[txn.date.year] += resolve_cop_equivalent(txn, reference_rate)
            elif txn.transaction_type == TransactionType.EXPENSE:
                y_expenses[txn.date.year] += resolve_cop_equivalent(txn, reference_rate)

        return [
            MonthlyOverviewRow(
                year=y,
                month=1,
                label=str(y),
                period_start=date(y, 1, 1),
                period_end=date(y, 12, 31),
                income_cop=y_income[y],
                expenses_cop=y_expenses[y],
            )
            for y in range(first_date.year, last_date.year + 1)
        ]

    monthly_income: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
    monthly_expenses: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)

    for txn in txns:
        key = (txn.date.year, txn.date.month)
        if txn.transaction_type == TransactionType.INCOME:
            monthly_income[key] += resolve_cop_equivalent(txn, reference_rate)
        elif txn.transaction_type == TransactionType.EXPENSE:
            monthly_expenses[key] += resolve_cop_equivalent(txn, reference_rate)

    rows = []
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
    overview_granularity: str = "monthly",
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
    normalized_granularity = overview_granularity.strip().lower()
    net_worth_evolution = compute_net_worth_evolution(reference_rate=ref_rate)
    monthly_overview = compute_monthly_overview(
        reference_rate=ref_rate,
        granularity=normalized_granularity,
    )
    period_cash_flow = compute_period_cash_flow(
        reference_rate=ref_rate,
        start_date=start_date,
        end_date=end_date,
    )
    active_goals = get_dashboard_goals(reference_rate=ref_rate, as_of_date=as_of_date)
    cash_reality = compute_cash_reality(
        available_cop=position.available_cop,
        active_goals=active_goals,
        reference_rate=ref_rate,
        as_of_date=as_of_date,
    )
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
        cash_reality=cash_reality,
        cop_share_pct=cop_share_pct,
        usd_share_pct=usd_share_pct,
        spending_by_category=spending_by_category,
        income_by_category=income_by_category,
        net_worth_evolution=net_worth_evolution,
        overview_granularity=normalized_granularity,
        monthly_overview=monthly_overview,
        period_cash_flow=period_cash_flow,
        active_goals=active_goals,
        health_status=health.status,
        failing_check_count=failing_count,
        missing_fx_usd_count=health.missing_fx_usd_count,
    )
