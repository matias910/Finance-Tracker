from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from django.utils import timezone

from finance.models import Account, Currency, Goal, Transaction, TransactionType
from finance.services.money import HUNDRED, ZERO, round_half_up


@dataclass(frozen=True)
class GoalMetrics:
    goal_id: int
    name: str
    currency: str
    deadline: date
    target_amount: Decimal
    reserved: Decimal
    spent: Decimal
    progress: Decimal
    remaining: Decimal
    progress_pct: Decimal
    req_monthly: Decimal
    target_cop: Decimal
    remaining_cop: Decimal
    icon: str = ""
    color: str = ""
    liquid_reserved_cop: Decimal = ZERO


def _convert_to_goal_currency(
    txn: Transaction,
    goal_currency: str,
    reference_rate: Decimal,
) -> Decimal:
    if txn.currency == goal_currency:
        return txn.amount
    rate = txn.fx_rate if txn.fx_rate is not None else reference_rate
    if txn.currency == Currency.USD and goal_currency == Currency.COP:
        return txn.amount * rate
    if txn.currency == Currency.COP and goal_currency == Currency.USD:
        return txn.amount / rate
    raise ValueError(f"Unsupported currency conversion: {txn.currency} -> {goal_currency}")


def compute_goal_metrics(
    reference_rate: Decimal,
    as_of_date: date | None = None,
) -> list[GoalMetrics]:
    """Compute exact Reserved, Spent, Progress, Remaining, %, and Req. Monthly per Goal.

    Implements:
    - Direct spend from reserved accounts (reduces Reserved without double-counting Progress)
    - FX-pair deduplication for split legs sharing both transfer_id and goal_id
    - Cross-currency conversion via locked fx_rate with reference_rate fallback
    - Inclusive calendar months for Req. Monthly, rounded to 2 decimal places (ROUND_HALF_UP)
    """
    today = as_of_date or timezone.localdate()
    goals = list(Goal.objects.all())
    goal_by_id = {g.id: g for g in goals}
    liquid_cop_account_ids = set(
        Account.objects.filter(currency=Currency.COP, is_available=True).values_list(
            "id", flat=True
        )
    )

    reserved_totals: dict[int, Decimal] = {g.id: ZERO for g in goals}
    spent_totals: dict[int, Decimal] = {g.id: ZERO for g in goals}
    reserved_by_account: dict[int, dict[int, Decimal]] = {
        g.id: defaultdict(lambda: ZERO) for g in goals
    }

    seen_fx_goal_pairs: set[tuple[str, int]] = set()

    goal_txns = (
        Transaction.objects.filter(goal__isnull=False)
        .select_related("goal", "from_account", "to_account")
        .order_by("date", "id")
    )

    for txn in goal_txns:
        goal_id = txn.goal_id
        if goal_id is None or goal_id not in goal_by_id:
            continue

        # FX-pair deduplication: count split FX legs sharing both transfer_id and goal only once
        if txn.transfer_id:
            pair_key = (txn.transfer_id, goal_id)
            if pair_key in seen_fx_goal_pairs:
                continue
            seen_fx_goal_pairs.add(pair_key)

        goal = goal_by_id[goal_id]
        native_amt = _convert_to_goal_currency(txn, goal.currency, reference_rate)

        if txn.transaction_type in (TransactionType.TRANSFER, TransactionType.INCOME):
            reserved_totals[goal_id] += native_amt
            if txn.to_account_id is not None:
                reserved_by_account[goal_id][txn.to_account_id] += native_amt
        elif txn.transaction_type == TransactionType.EXPENSE:
            spent_totals[goal_id] += native_amt
            if txn.from_account_id is not None:
                acct_reserved = reserved_by_account[goal_id][txn.from_account_id]
                if acct_reserved > ZERO:
                    deduction = min(native_amt, acct_reserved)
                    reserved_by_account[goal_id][txn.from_account_id] -= deduction
                    reserved_totals[goal_id] -= deduction

    results: list[GoalMetrics] = []
    for goal in goals:
        reserved = reserved_totals[goal.id]
        spent = spent_totals[goal.id]
        progress = reserved + spent
        remaining = max(ZERO, goal.target_amount - progress)

        if goal.target_amount > ZERO:
            progress_pct = round_half_up((progress / goal.target_amount) * HUNDRED, places=1)
        else:
            progress_pct = ZERO

        if remaining <= ZERO:
            req_monthly = ZERO
        else:
            months_inclusive = max(
                1,
                (goal.deadline.year - today.year) * 12 + (goal.deadline.month - today.month) + 1,
            )
            req_monthly = round_half_up(remaining / Decimal(months_inclusive), places=2)

        if goal.currency == Currency.USD:
            target_cop = goal.target_amount * reference_rate
            remaining_cop = remaining * reference_rate
        else:
            target_cop = goal.target_amount
            remaining_cop = remaining

        raw_liquid_reserved = sum(
            (
                max(ZERO, amt)
                for acct_id, amt in reserved_by_account[goal.id].items()
                if acct_id in liquid_cop_account_ids
            ),
            ZERO,
        )
        clamped_liquid_native = min(raw_liquid_reserved, max(ZERO, reserved))
        if goal.currency == Currency.USD:
            liquid_reserved_cop = (
                round_half_up(clamped_liquid_native * reference_rate, places=2)
                if reference_rate > ZERO
                else ZERO
            )
        else:
            liquid_reserved_cop = round_half_up(clamped_liquid_native, places=2)

        results.append(
            GoalMetrics(
                goal_id=goal.id,
                name=goal.name,
                currency=goal.currency,
                deadline=goal.deadline,
                target_amount=goal.target_amount,
                reserved=reserved,
                spent=spent,
                progress=progress,
                remaining=remaining,
                progress_pct=progress_pct,
                req_monthly=req_monthly,
                target_cop=target_cop,
                remaining_cop=remaining_cop,
                icon=goal.icon,
                color=goal.color,
                liquid_reserved_cop=liquid_reserved_cop,
            )
        )

    return results


def get_dashboard_goals(
    reference_rate: Decimal,
    as_of_date: date | None = None,
) -> list[GoalMetrics]:
    """Return active goals (Remaining > 0) sorted by nearest deadline for the Dashboard."""
    metrics = compute_goal_metrics(reference_rate=reference_rate, as_of_date=as_of_date)
    active = [m for m in metrics if m.remaining > ZERO]
    return sorted(active, key=lambda m: (m.deadline, m.goal_id))
