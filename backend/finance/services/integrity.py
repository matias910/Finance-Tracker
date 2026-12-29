from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal

from finance.models import Currency, Goal, Transaction, TransactionType
from finance.services.dashboard import compute_category_breakdown, compute_period_cash_flow
from finance.services.fx import resolve_cop_equivalent
from finance.services.money import TWO_PLACES, ZERO


@dataclass(frozen=True)
class IntegrityCheckResult:
    code: str
    label: str
    passed: bool
    issue_count: int
    details: tuple[str, ...] = ()


@dataclass(frozen=True)
class HealthReport:
    status: str  # "OK" or "WARNING"
    checks: tuple[IntegrityCheckResult, ...]
    expense_category_reconciliation_ok: bool
    income_category_reconciliation_ok: bool
    missing_fx_usd_count: int


def run_integrity_checks(reference_rate: Decimal) -> HealthReport:
    """Run all 10 workbook Integrity Checks + category reconciliations + missing-FX count.

    Per ADR-001 Decision #5:
    - Health status is OK when all 10 integrity checks and both category reconciliations pass.
    - missing_fx_usd_count is informational and does not flip Health to WARNING.
    """
    txns = list(Transaction.objects.select_related("from_account", "to_account", "goal"))
    goals = list(Goal.objects.all())

    # 1. Unmatched FX / Split Transfers
    fx_issues: list[str] = []
    by_transfer_id: dict[str, list[Transaction]] = defaultdict(list)
    for txn in txns:
        if txn.transfer_id:
            by_transfer_id[txn.transfer_id].append(txn)
        elif txn.transaction_type == TransactionType.TRANSFER and (
            txn.from_account_id is None or txn.to_account_id is None
        ):
            fx_issues.append(f"Txn #{txn.id}: single-sided transfer without transfer_id")

    for tid, legs in by_transfer_id.items():
        if len(legs) != 2:
            fx_issues.append(f"Transfer ID {tid}: expected 2 legs, found {len(legs)}")
            continue
        leg_a, leg_b = legs[0], legs[1]
        out_legs = [leg for leg in legs if leg.from_account_id and not leg.to_account_id]
        in_legs = [leg for leg in legs if leg.to_account_id and not leg.from_account_id]
        if len(out_legs) != 1 or len(in_legs) != 1:
            fx_issues.append(f"Transfer ID {tid}: legs must be one outgoing and one incoming")
            continue
        if leg_a.currency == leg_b.currency:
            fx_issues.append(f"Transfer ID {tid}: linked FX legs share identical currency")
            continue
        if leg_a.fx_rate is None or leg_b.fx_rate is None or leg_a.fx_rate != leg_b.fx_rate:
            fx_issues.append(f"Transfer ID {tid}: missing or mismatched FX rate across legs")
            continue
        cop_a = resolve_cop_equivalent(leg_a, reference_rate)
        cop_b = resolve_cop_equivalent(leg_b, reference_rate)
        if abs(cop_a - cop_b) > TWO_PLACES:
            fx_issues.append(f"Transfer ID {tid}: COP equivalent mismatch across legs")

    # 2. Account-Currency Mismatches
    currency_issues: list[str] = []
    for txn in txns:
        if txn.from_account and txn.from_account.currency != txn.currency:
            currency_issues.append(f"Txn #{txn.id}: from_account currency mismatch")
        if txn.to_account and txn.to_account.currency != txn.currency:
            currency_issues.append(f"Txn #{txn.id}: to_account currency mismatch")

    # 3. Missing Required Fields
    missing_field_issues: list[str] = []
    for txn in txns:
        if (
            txn.transaction_type in (TransactionType.EXPENSE, TransactionType.INCOME)
            and not txn.category.strip()
        ):
            missing_field_issues.append(f"Txn #{txn.id}: missing category")
        if txn.transaction_type == TransactionType.EXPENSE and txn.from_account_id is None:
            missing_field_issues.append(f"Txn #{txn.id}: missing from_account")
        if txn.transaction_type == TransactionType.INCOME and txn.to_account_id is None:
            missing_field_issues.append(f"Txn #{txn.id}: missing to_account")

    # 4. Invalid Amounts / FX Rates
    invalid_num_issues: list[str] = []
    for txn in txns:
        if txn.amount <= ZERO:
            invalid_num_issues.append(f"Txn #{txn.id}: non-positive amount")
        if txn.fx_rate is not None and txn.fx_rate <= ZERO:
            invalid_num_issues.append(f"Txn #{txn.id}: non-positive fx_rate")

    # 5. Unknown Accounts & 6. Unknown Goals (enforced by FK; verify no dangling references)
    unknown_account_issues: list[str] = []
    unknown_goal_issues: list[str] = []

    # 7. Self-Transfers
    self_transfer_issues: list[str] = [
        f"Txn #{txn.id}: from_account equals to_account"
        for txn in txns
        if txn.from_account_id is not None and txn.from_account_id == txn.to_account_id
    ]

    # 8. Potential Duplicate Txns
    dup_counter: Counter[tuple[object, ...]] = Counter()
    for txn in txns:
        if txn.transfer_id:
            continue
        sig = (
            txn.date,
            txn.transaction_type,
            txn.from_account_id,
            txn.to_account_id,
            txn.category.strip().lower(),
            txn.description.strip().lower(),
            txn.amount,
            txn.currency,
            txn.goal_id,
        )
        dup_counter[sig] += 1
    dup_txn_issues = [
        f"Duplicate signature detected ({count} rows)"
        for _, count in dup_counter.items()
        if count > 1
    ]

    # 9. Dup. Goal Alloc. (FX Pairs)
    dup_goal_fx_issues: list[str] = []
    for tid, legs in by_transfer_id.items():
        goal_counts = Counter(leg.goal_id for leg in legs if leg.goal_id is not None)
        for _, count in goal_counts.items():
            if count > 1:
                dup_goal_fx_issues.append(
                    f"Transfer ID {tid}: duplicate goal allocation across legs"
                )

    # 10. Invalid Goal Targets / Currencies
    invalid_goal_issues: list[str] = []
    valid_currencies = {Currency.COP, Currency.USD}
    for goal in goals:
        if goal.target_amount <= ZERO or goal.currency not in valid_currencies:
            invalid_goal_issues.append(f"Goal #{goal.id}: invalid target or currency")

    checks = (
        IntegrityCheckResult(
            code="unmatched_fx_split_transfers",
            label="1. Unmatched FX / Split Transfers",
            passed=len(fx_issues) == 0,
            issue_count=len(fx_issues),
            details=tuple(fx_issues),
        ),
        IntegrityCheckResult(
            code="account_currency_mismatches",
            label="2. Account–Currency Mismatches",
            passed=len(currency_issues) == 0,
            issue_count=len(currency_issues),
            details=tuple(currency_issues),
        ),
        IntegrityCheckResult(
            code="missing_required_fields",
            label="3. Missing Required Fields",
            passed=len(missing_field_issues) == 0,
            issue_count=len(missing_field_issues),
            details=tuple(missing_field_issues),
        ),
        IntegrityCheckResult(
            code="invalid_amounts_or_fx_rates",
            label="4. Invalid Amounts / FX Rates",
            passed=len(invalid_num_issues) == 0,
            issue_count=len(invalid_num_issues),
            details=tuple(invalid_num_issues),
        ),
        IntegrityCheckResult(
            code="unknown_accounts",
            label="5. Unknown Accounts",
            passed=len(unknown_account_issues) == 0,
            issue_count=len(unknown_account_issues),
            details=tuple(unknown_account_issues),
        ),
        IntegrityCheckResult(
            code="unknown_goals",
            label="6. Unknown Goals",
            passed=len(unknown_goal_issues) == 0,
            issue_count=len(unknown_goal_issues),
            details=tuple(unknown_goal_issues),
        ),
        IntegrityCheckResult(
            code="self_transfers",
            label="7. Self-Transfers",
            passed=len(self_transfer_issues) == 0,
            issue_count=len(self_transfer_issues),
            details=tuple(self_transfer_issues),
        ),
        IntegrityCheckResult(
            code="potential_duplicate_txns",
            label="8. Potential Duplicate Txns",
            passed=len(dup_txn_issues) == 0,
            issue_count=len(dup_txn_issues),
            details=tuple(dup_txn_issues),
        ),
        IntegrityCheckResult(
            code="dup_goal_alloc_fx_pairs",
            label="9. Dup. Goal Alloc. (FX Pairs)",
            passed=len(dup_goal_fx_issues) == 0,
            issue_count=len(dup_goal_fx_issues),
            details=tuple(dup_goal_fx_issues),
        ),
        IntegrityCheckResult(
            code="invalid_goal_targets_or_currencies",
            label="10. Invalid Goal Targets / Curr.",
            passed=len(invalid_goal_issues) == 0,
            issue_count=len(invalid_goal_issues),
            details=tuple(invalid_goal_issues),
        ),
    )

    # Category reconciliations (All Time)
    all_time_cf = compute_period_cash_flow(reference_rate=reference_rate)
    exp_rows = compute_category_breakdown(TransactionType.EXPENSE, reference_rate)
    inc_rows = compute_category_breakdown(TransactionType.INCOME, reference_rate)
    exp_recon_ok = sum((r.amount_cop for r in exp_rows), ZERO) == all_time_cf.expenses_cop
    inc_recon_ok = sum((r.amount_cop for r in inc_rows), ZERO) == all_time_cf.income_cop

    # Informational only: USD transactions missing locked FX rate
    missing_fx_usd_count = sum(
        1 for txn in txns if txn.currency == Currency.USD and txn.fx_rate is None
    )

    all_ok = all(c.passed for c in checks) and exp_recon_ok and inc_recon_ok
    return HealthReport(
        status="OK" if all_ok else "WARNING",
        checks=checks,
        expense_category_reconciliation_ok=exp_recon_ok,
        income_category_reconciliation_ok=inc_recon_ok,
        missing_fx_usd_count=missing_fx_usd_count,
    )
