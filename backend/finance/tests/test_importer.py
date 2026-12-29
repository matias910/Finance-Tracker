from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pytest

from finance.importers.csv_importer import import_workbook
from finance.models import Account, Goal, ImportBatch, ImportRowStatus, Transaction
from finance.services.ledger import compute_account_balances

SYNTHETIC_DIR = Path(__file__).resolve().parent / "fixtures" / "synthetic"


@pytest.mark.django_db
def test_importer_dry_run_rolls_back_and_reports_warnings() -> None:
    report = import_workbook(SYNTHETIC_DIR, dry_run=True)

    assert report.dry_run is True
    assert report.batch_id is None
    assert report.rows_read == 4 + 2 + 9
    assert report.rows_accepted == 15
    assert report.rows_rejected == 0
    assert report.rows_skipped == 0
    # "Trip Fund " has trailing whitespace in Goals.csv and Transactions.csv
    assert report.warning_count == 2
    assert Account.objects.count() == 0
    assert Goal.objects.count() == 0
    assert Transaction.objects.count() == 0
    assert ImportBatch.objects.count() == 0


@pytest.mark.django_db
def test_importer_commit_and_idempotency_on_rerun() -> None:
    first = import_workbook(SYNTHETIC_DIR, dry_run=False)
    assert first.rows_accepted == 15
    assert first.rows_rejected == 0
    assert first.warning_count == 2
    assert Goal.objects.filter(name="Trip Fund").exists()

    balances = compute_account_balances()
    by_name = {acc.name: balances[acc.id] for acc in Account.objects.all()}
    assert by_name["Checking"] == Decimal("1100000.00")
    assert by_name["Goal Vault"] == Decimal("300000.00")
    assert by_name["USD Wallet"] == Decimal("250.50")
    assert by_name["Receivable"] == Decimal("0.00")

    # Second run must skip every already-imported account, goal, and transaction
    second = import_workbook(SYNTHETIC_DIR, dry_run=False)
    assert second.rows_read == 15
    assert second.rows_accepted == 0
    assert second.rows_skipped == 15
    assert second.rows_rejected == 0
    assert Transaction.objects.count() == 9


@pytest.mark.django_db
def test_importer_rejects_malformed_row_without_dropping_valid_rows(tmp_path: Path) -> None:
    (tmp_path / "Accounts.csv").write_text(
        "Account,Type,Currency,Opening Balance,Current Balance,Available?,Net Worth\n"
        'Checking,Bank,COP,"$100,000","$100,000",Yes,Yes\n',
        encoding="utf-8",
    )
    (tmp_path / "Goals.csv").write_text(
        "Goal,Target,Deadline,Reserved,Spent,Progress,Remaining,"
        "Progress (%),Currency,Req. Monthly\n",
        encoding="utf-8",
    )
    (tmp_path / "Transactions.csv").write_text(
        "Date,Type,From Account,To Account,Category,Description,Amount,"
        "Currency,Goal,Month,Transaction FX Rate,COP Equivalent,Transfer ID\n"
        '2026/12/01,Expense,Checking,,Food,Valid,"$10,000",COP,,December 2026,,10000,\n'
        '2026/12/02,Expense,NonExistent,,Food,Invalid,"$5,000",COP,,December 2026,,5000,\n',
        encoding="utf-8",
    )

    report = import_workbook(tmp_path, dry_run=False)
    assert report.rows_accepted == 2  # 1 account + 1 valid txn
    assert report.rows_rejected == 1
    rejected_logs = [entry for entry in report.row_logs if entry.status == ImportRowStatus.REJECTED]
    assert len(rejected_logs) == 1
    assert "Unknown From Account" in rejected_logs[0].message
