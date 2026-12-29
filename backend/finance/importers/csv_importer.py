from __future__ import annotations

import csv
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from finance.models import (
    Account,
    AccountType,
    Currency,
    FxRate,
    FxRateSource,
    Goal,
    ImportBatch,
    ImportRowLog,
    ImportRowStatus,
    Transaction,
    TransactionType,
)


@dataclass(frozen=True)
class RowLogEntry:
    source_file: str
    row_number: int
    status: str
    message: str


@dataclass
class ImportReport:
    source_name: str
    dry_run: bool
    batch_id: int | None = None
    reference_fx_rate: Decimal | None = None
    rows_read: int = 0
    rows_accepted: int = 0
    rows_rejected: int = 0
    rows_skipped: int = 0
    warning_count: int = 0
    row_logs: list[RowLogEntry] = field(default_factory=list)


def _parse_money(raw: str) -> Decimal:
    cleaned = raw.strip().replace("$", "").replace(",", "")
    if not cleaned:
        raise ValueError("Empty monetary value")
    try:
        return Decimal(cleaned)
    except InvalidOperation as exc:
        raise ValueError("Invalid decimal monetary value") from exc


def _parse_bool_yes_no(raw: str) -> bool:
    val = raw.strip().lower()
    if val in ("yes", "true", "1"):
        return True
    if val in ("no", "false", "0"):
        return False
    raise ValueError(f"Expected Yes/No boolean, got '{raw}'")


def _parse_date(raw: str) -> date:
    cleaned = raw.strip()
    for fmt in ("%Y/%m/%d", "%Y-%m-%d"):
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Unsupported date format: '{cleaned}'")


def _find_csv(source_dir: Path, suffix: str) -> Path | None:
    exact = source_dir / suffix
    if exact.exists():
        return exact
    for candidate in sorted(source_dir.glob("*.csv")):
        if candidate.name.lower().endswith(suffix.lower()):
            return candidate
    return None


def _extract_dashboard_fx_rate(dashboard_csv: Path) -> Decimal | None:
    with dashboard_csv.open(newline="", encoding="utf-8-sig") as f:
        for row in csv.reader(f):
            for idx, cell in enumerate(row):
                if cell.strip() == "USD/COP Rate" and idx + 1 < len(row):
                    val = row[idx + 1].strip()
                    if val:
                        return Decimal(val)
    return None


def _trim_with_warning(
    raw: str,
    *,
    field_name: str,
    source_file: str,
    row_number: int,
    warnings: list[RowLogEntry],
) -> str:
    trimmed = raw.strip()
    if raw != trimmed:
        warnings.append(
            RowLogEntry(
                source_file=source_file,
                row_number=row_number,
                status=ImportRowStatus.WARNING,
                message=f"Trimmed leading/trailing whitespace on field '{field_name}'",
            )
        )
    return trimmed


def import_workbook(
    source_dir: Path | str,
    *,
    dry_run: bool = False,
    reference_rate: Decimal | str | None = None,
) -> ImportReport:
    """Import Accounts, Goals, Transactions, and optional baseline FX rate from CSV files.

    Guarantees:
    - Idempotent on re-run (existing Accounts, Goals, and source_row_key Transactions are skipped).
    - Dry-run rolls back all database mutations while returning the full row-level report.
    - Never silently drops, coerces, or rounds monetary values.
    """
    src_path = Path(source_dir)
    if not src_path.is_dir():
        raise FileNotFoundError(f"Source directory not found: {src_path}")

    accounts_csv = _find_csv(src_path, "Accounts.csv")
    goals_csv = _find_csv(src_path, "Goals.csv")
    txns_csv = _find_csv(src_path, "Transactions.csv")
    dashboard_csv = _find_csv(src_path, "Dashboard.csv")

    if not accounts_csv or not goals_csv or not txns_csv:
        raise FileNotFoundError(
            "Expected Accounts.csv, Goals.csv, and Transactions.csv (or prefixed equivalents) "
            f"in {src_path}"
        )

    resolved_ref_rate: Decimal | None = None
    if reference_rate is not None:
        resolved_ref_rate = Decimal(str(reference_rate))
    elif dashboard_csv is not None:
        resolved_ref_rate = _extract_dashboard_fx_rate(dashboard_csv)

    report = ImportReport(
        source_name=src_path.name,
        dry_run=dry_run,
        reference_fx_rate=resolved_ref_rate,
    )

    valid_currencies = set(Currency.values)
    valid_account_types = set(AccountType.values)
    valid_txn_types = set(TransactionType.values)

    with transaction.atomic():
        batch = ImportBatch.objects.create(
            source_name=src_path.name,
            dry_run=dry_run,
            reference_fx_rate=resolved_ref_rate,
        )
        pending_logs: list[ImportRowLog] = []

        def record(
            source_file: str,
            row_number: int,
            status: str,
            message: str,
            raw_payload: dict[str, str] | None = None,
        ) -> None:
            report.row_logs.append(
                RowLogEntry(
                    source_file=source_file,
                    row_number=row_number,
                    status=status,
                    message=message,
                )
            )
            if status == ImportRowStatus.ACCEPTED:
                report.rows_accepted += 1
            elif status == ImportRowStatus.REJECTED:
                report.rows_rejected += 1
            elif status == ImportRowStatus.SKIPPED:
                report.rows_skipped += 1
            elif status == ImportRowStatus.WARNING:
                report.warning_count += 1

            pending_logs.append(
                ImportRowLog(
                    batch=batch,
                    source_file=source_file,
                    row_number=row_number,
                    status=status,
                    message=message,
                    raw_payload=raw_payload or {},
                )
            )

        # 0. Baseline FX rate (idempotent)
        if resolved_ref_rate is not None:
            exists = FxRate.objects.filter(
                pair="USD/COP",
                rate=resolved_ref_rate,
                source=FxRateSource.CSV_BASELINE,
            ).exists()
            if not exists:
                FxRate.objects.create(
                    pair="USD/COP",
                    rate=resolved_ref_rate,
                    observed_at=timezone.now(),
                    source=FxRateSource.CSV_BASELINE,
                    is_manual_override=False,
                )

        # 1. Import Accounts
        with accounts_csv.open(newline="", encoding="utf-8-sig") as f:
            for row_num, row in enumerate(csv.DictReader(f), start=2):
                report.rows_read += 1
                row_warnings: list[RowLogEntry] = []
                try:
                    name = _trim_with_warning(
                        row.get("Account", ""),
                        field_name="Account",
                        source_file=accounts_csv.name,
                        row_number=row_num,
                        warnings=row_warnings,
                    )
                    acc_type = row.get("Type", "").strip()
                    currency = row.get("Currency", "").strip()
                    if not name:
                        raise ValueError("Missing account name")
                    if acc_type not in valid_account_types:
                        raise ValueError(f"Unsupported account type '{acc_type}'")
                    if currency not in valid_currencies:
                        raise ValueError(f"Unsupported currency '{currency}'")

                    opening_balance = _parse_money(row.get("Opening Balance", ""))
                    is_available = _parse_bool_yes_no(row.get("Available?", "No"))
                    include_in_nw = _parse_bool_yes_no(row.get("Net Worth", "Yes"))

                    for w in row_warnings:
                        record(w.source_file, w.row_number, w.status, w.message)

                    if Account.objects.filter(name=name).exists():
                        record(
                            accounts_csv.name,
                            row_num,
                            ImportRowStatus.SKIPPED,
                            "Account already exists",
                        )
                        continue

                    Account.objects.create(
                        name=name,
                        account_type=acc_type,
                        currency=currency,
                        opening_balance=opening_balance,
                        is_available=is_available,
                        include_in_net_worth=include_in_nw,
                        display_order=row_num - 1,
                    )
                    record(accounts_csv.name, row_num, ImportRowStatus.ACCEPTED, "Account imported")
                except (ValueError, ValidationError) as exc:
                    record(
                        accounts_csv.name,
                        row_num,
                        ImportRowStatus.REJECTED,
                        str(exc),
                        raw_payload=dict(row),
                    )

        # 2. Import Goals
        with goals_csv.open(newline="", encoding="utf-8-sig") as f:
            for row_num, row in enumerate(csv.DictReader(f), start=2):
                report.rows_read += 1
                row_warnings = []
                try:
                    name = _trim_with_warning(
                        row.get("Goal", ""),
                        field_name="Goal",
                        source_file=goals_csv.name,
                        row_number=row_num,
                        warnings=row_warnings,
                    )
                    currency = row.get("Currency", "").strip()
                    if not name:
                        raise ValueError("Missing goal name")
                    if currency not in valid_currencies:
                        raise ValueError(f"Unsupported currency '{currency}'")

                    target_amount = _parse_money(row.get("Target", ""))
                    if target_amount <= Decimal("0"):
                        raise ValueError("Goal target_amount must be positive")
                    deadline = _parse_date(row.get("Deadline", ""))

                    for w in row_warnings:
                        record(w.source_file, w.row_number, w.status, w.message)

                    if Goal.objects.filter(name=name).exists():
                        record(
                            goals_csv.name,
                            row_num,
                            ImportRowStatus.SKIPPED,
                            "Goal already exists",
                        )
                        continue

                    Goal.objects.create(
                        name=name,
                        target_amount=target_amount,
                        currency=currency,
                        deadline=deadline,
                    )
                    record(goals_csv.name, row_num, ImportRowStatus.ACCEPTED, "Goal imported")
                except (ValueError, ValidationError) as exc:
                    record(
                        goals_csv.name,
                        row_num,
                        ImportRowStatus.REJECTED,
                        str(exc),
                        raw_payload=dict(row),
                    )

        accounts_by_name = {acc.name: acc for acc in Account.objects.all()}
        goals_by_name = {g.name: g for g in Goal.objects.all()}

        # 3. Import Transactions
        with txns_csv.open(newline="", encoding="utf-8-sig") as f:
            for row_num, row in enumerate(csv.DictReader(f), start=2):
                report.rows_read += 1
                row_warnings = []
                source_key = f"{txns_csv.name}:row-{row_num}"
                try:
                    if Transaction.objects.filter(source_row_key=source_key).exists():
                        record(
                            txns_csv.name,
                            row_num,
                            ImportRowStatus.SKIPPED,
                            "Transaction already imported",
                        )
                        continue

                    txn_date = _parse_date(row.get("Date", ""))
                    txn_type = row.get("Type", "").strip()
                    if txn_type not in valid_txn_types:
                        raise ValueError(f"Unsupported transaction type '{txn_type}'")

                    from_name = _trim_with_warning(
                        row.get("From Account", ""),
                        field_name="From Account",
                        source_file=txns_csv.name,
                        row_number=row_num,
                        warnings=row_warnings,
                    )
                    to_name = _trim_with_warning(
                        row.get("To Account", ""),
                        field_name="To Account",
                        source_file=txns_csv.name,
                        row_number=row_num,
                        warnings=row_warnings,
                    )
                    category = _trim_with_warning(
                        row.get("Category", ""),
                        field_name="Category",
                        source_file=txns_csv.name,
                        row_number=row_num,
                        warnings=row_warnings,
                    )
                    goal_name = _trim_with_warning(
                        row.get("Goal", ""),
                        field_name="Goal",
                        source_file=txns_csv.name,
                        row_number=row_num,
                        warnings=row_warnings,
                    )

                    description = row.get("Description", "").strip()
                    currency = row.get("Currency", "").strip()
                    if currency not in valid_currencies:
                        raise ValueError(f"Unsupported currency '{currency}'")

                    amount = _parse_money(row.get("Amount", ""))
                    if amount <= Decimal("0"):
                        raise ValueError("Transaction amount must be positive")

                    fx_raw = row.get("Transaction FX Rate", "").strip()
                    fx_rate: Decimal | None = None
                    if fx_raw:
                        fx_rate = _parse_money(fx_raw)
                        if fx_rate <= Decimal("0"):
                            raise ValueError("Transaction FX Rate must be positive")

                    transfer_id = row.get("Transfer ID", "").strip()

                    from_acc = None
                    if from_name:
                        from_acc = accounts_by_name.get(from_name)
                        if from_acc is None:
                            raise ValueError(f"Unknown From Account '{from_name}'")

                    to_acc = None
                    if to_name:
                        to_acc = accounts_by_name.get(to_name)
                        if to_acc is None:
                            raise ValueError(f"Unknown To Account '{to_name}'")

                    goal_obj = None
                    if goal_name:
                        goal_obj = goals_by_name.get(goal_name)
                        if goal_obj is None:
                            raise ValueError(f"Unknown Goal '{goal_name}'")

                    txn = Transaction(
                        date=txn_date,
                        transaction_type=txn_type,
                        from_account=from_acc,
                        to_account=to_acc,
                        category=category,
                        description=description,
                        amount=amount,
                        currency=currency,
                        goal=goal_obj,
                        fx_rate=fx_rate,
                        transfer_id=transfer_id,
                        source_row_key=source_key,
                        import_batch=batch,
                    )
                    txn.full_clean()
                    with transaction.atomic():
                        txn.save()

                    for w in row_warnings:
                        record(w.source_file, w.row_number, w.status, w.message)
                    record(
                        txns_csv.name,
                        row_num,
                        ImportRowStatus.ACCEPTED,
                        "Transaction imported",
                    )
                except (ValueError, ValidationError, IntegrityError) as exc:
                    record(
                        txns_csv.name,
                        row_num,
                        ImportRowStatus.REJECTED,
                        str(exc),
                        raw_payload=dict(row),
                    )

        batch.rows_read = report.rows_read
        batch.rows_accepted = report.rows_accepted
        batch.rows_rejected = report.rows_rejected
        batch.rows_skipped = report.rows_skipped
        batch.warning_count = report.warning_count
        batch.save()
        ImportRowLog.objects.bulk_create(pending_logs)
        report.batch_id = None if dry_run else batch.id

        if dry_run:
            transaction.set_rollback(True)

    return report
