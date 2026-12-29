from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from finance.importers.csv_importer import import_workbook
from finance.models import Account, Goal, Transaction, TransactionType
from finance.services.dashboard import (
    compute_category_breakdown,
    compute_monthly_overview,
    compute_period_cash_flow,
    resolve_period_bounds,
)
from finance.services.goals import compute_goal_metrics, get_dashboard_goals
from finance.services.integrity import run_integrity_checks
from finance.services.ledger import (
    compute_account_balances,
    compute_current_position,
    compute_net_worth_evolution,
)
from finance.services.money import round_cop_display

REPO_ROOT = Path(__file__).resolve().parents[3]
SOURCE_DIR = REPO_ROOT / "fixtures" / "source"
EXPECTED_FILE = REPO_ROOT / "fixtures" / "expected" / "golden_baseline.json"

HAS_REAL_FIXTURES = (
    SOURCE_DIR / "Finance Tracker - Transactions.csv"
).exists() and EXPECTED_FILE.exists()


@pytest.mark.django_db
@pytest.mark.skipif(
    not HAS_REAL_FIXTURES,
    reason="Real gitignored fixtures/source and fixtures/expected not present in this environment.",
)
def test_golden_reconciliation_release_gate() -> None:
    expected = json.loads(EXPECTED_FILE.read_text(encoding="utf-8"))
    meta = expected["metadata"]
    as_of_date = date.fromisoformat(meta["as_of_date"])
    ref_rate = Decimal(meta["reference_fx_rate"])

    # 1. Dry-run first must succeed with 0 rejections and leave DB empty
    dry_report = import_workbook(SOURCE_DIR, dry_run=True)
    assert dry_report.rows_rejected == 0
    assert Transaction.objects.count() == 0

    # 2. Commit import
    report = import_workbook(SOURCE_DIR, dry_run=False)
    assert report.rows_rejected == 0
    assert report.reference_fx_rate == ref_rate
    assert Account.objects.count() == meta["total_accounts"]
    assert Goal.objects.count() == meta["total_goals"]
    assert Transaction.objects.count() == meta["total_transactions"]

    # 3. Every Account Balance
    balances = compute_account_balances(as_of_date=as_of_date)
    actual_by_name = {acc.name: balances[acc.id] for acc in Account.objects.all()}
    for acc_name, exp_bal in expected["accounts"].items():
        assert actual_by_name[acc_name] == Decimal(exp_bal), f"Balance mismatch for {acc_name}"

    # 4. Current Position (Currency totals, Net Worth, Available COP, Floor, Buffer, Status)
    pos = compute_current_position(reference_rate=ref_rate, as_of_date=as_of_date)
    exp_pos = expected["current_position"]
    assert pos.cop_total == Decimal(exp_pos["cop_total"])
    assert pos.usd_total == Decimal(exp_pos["usd_total"])
    assert round_cop_display(pos.usd_value_cop) == Decimal(exp_pos["usd_value_cop_display"])
    assert round_cop_display(pos.net_worth_cop) == Decimal(exp_pos["net_worth_cop_display"])
    assert pos.available_cop == Decimal(exp_pos["available_cop"])
    assert pos.net_worth_floor_cop == Decimal(exp_pos["net_worth_floor_cop"])
    assert round_cop_display(pos.buffer_cop) == Decimal(exp_pos["buffer_cop_display"])
    assert pos.floor_status == exp_pos["floor_status"]

    # 5. Net Worth Evolution (Jul-Dec 2026)
    evolution = compute_net_worth_evolution(reference_rate=ref_rate)
    actual_evol = [
        {"label": pt.label, "net_worth_cop": str(round_cop_display(pt.net_worth_cop))}
        for pt in evolution
    ]
    assert actual_evol == expected["net_worth_evolution_display"]

    # 6. Monthly Overview (Jul-Dec 2026)
    monthly = compute_monthly_overview(reference_rate=ref_rate)
    actual_monthly = [
        {
            "label": row.label,
            "income_cop": str(round_cop_display(row.income_cop)),
            "expenses_cop": str(round_cop_display(row.expenses_cop)),
        }
        for row in monthly
    ]
    assert actual_monthly == expected["monthly_overview_display"]

    # 7. December 2026 Period Cash Flow
    dec_start, dec_end = resolve_period_bounds("This Month", as_of_date=as_of_date)
    exp_cf = expected["december_2026_cash_flow"]
    assert dec_start == date.fromisoformat(exp_cf["start_date"])
    assert dec_end == date.fromisoformat(exp_cf["end_date"])

    cf = compute_period_cash_flow(reference_rate=ref_rate, start_date=dec_start, end_date=dec_end)
    assert round_cop_display(cf.income_cop) == Decimal(exp_cf["income_cop_display"])
    assert round_cop_display(cf.expenses_cop) == Decimal(exp_cf["expenses_cop_display"])
    assert round_cop_display(cf.period_savings_cop) == Decimal(exp_cf["period_savings_cop_display"])
    assert cf.savings_rate_pct == Decimal(exp_cf["savings_rate_pct"])
    assert cf.transaction_count == exp_cf["transaction_count"]

    # 8. December 2026 Spending & Income by Category
    exp_breakdown = {
        r.category: {"amount_display": str(round_cop_display(r.amount_cop)), "pct": str(r.pct)}
        for r in compute_category_breakdown(
            TransactionType.EXPENSE,
            ref_rate,
            start_date=dec_start,
            end_date=dec_end,
        )
    }
    assert exp_breakdown == expected["december_2026_spending_by_category"]

    inc_breakdown = {
        r.category: {"amount_display": str(round_cop_display(r.amount_cop)), "pct": str(r.pct)}
        for r in compute_category_breakdown(
            TransactionType.INCOME,
            ref_rate,
            start_date=dec_start,
            end_date=dec_end,
        )
    }
    assert inc_breakdown == expected["december_2026_income_by_category"]

    # 9. All 7 Goals (native currency) & Dashboard Active Goals (COP display)
    goal_metrics = {
        g.name: g for g in compute_goal_metrics(reference_rate=ref_rate, as_of_date=as_of_date)
    }
    for name, exp_g in expected["goals"].items():
        actual_g = goal_metrics[name]
        assert actual_g.currency == exp_g["currency"]
        assert actual_g.target_amount == Decimal(exp_g["target"])
        assert actual_g.reserved == Decimal(exp_g["reserved"])
        assert actual_g.spent == Decimal(exp_g["spent"])
        assert actual_g.progress == Decimal(exp_g["progress"])
        assert actual_g.remaining == Decimal(exp_g["remaining"])
        assert actual_g.progress_pct == Decimal(exp_g["progress_pct"])
        assert actual_g.req_monthly == Decimal(exp_g["req_monthly"])

    dash_goals = [
        {
            "name": g.name,
            "target_cop": str(round_cop_display(g.target_cop)),
            "remaining_cop": str(round_cop_display(g.remaining_cop)),
        }
        for g in get_dashboard_goals(reference_rate=ref_rate, as_of_date=as_of_date)
    ]
    assert dash_goals == expected["dashboard_active_goals_cop_display"]

    # 10. Integrity Checks & Health Badge
    health = run_integrity_checks(reference_rate=ref_rate)
    exp_health = expected["health"]
    assert health.status == exp_health["status"]
    assert (
        health.expense_category_reconciliation_ok
        is exp_health["expense_category_reconciliation_ok"]
    )
    assert (
        health.income_category_reconciliation_ok is exp_health["income_category_reconciliation_ok"]
    )
    assert health.missing_fx_usd_count == exp_health["missing_fx_usd_count"]
    assert all(check.passed for check in health.checks)
