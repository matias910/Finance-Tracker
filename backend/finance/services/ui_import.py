from __future__ import annotations

import csv
import io
import json
import tempfile
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from finance.importers.csv_importer import ImportReport, RowLogEntry, import_workbook
from finance.models import (
    GOAL_COLOR_SLUGS,
    GOAL_ICON_SLUGS,
    Account,
    AccountType,
    CategoryCap,
    Currency,
    FinanceSettings,
    FxRate,
    FxRateSource,
    Goal,
    ImportBatch,
    ImportRowLog,
    ImportRowStatus,
    ScheduledFrequency,
    ScheduledPostingMode,
    ScheduledTransaction,
    ScheduledTransactionType,
    Transaction,
    TransactionType,
)
from finance.services.scheduled import compute_initial_next_run_date, validate_scheduled_rule

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024  # 25 MB


class UiImportError(ValueError):
    """Raised when an uploaded import file is malformed or unsupported."""


@dataclass
class UiImportResult:
    detected_format: str
    report: ImportReport
    truncated_logs: bool = False
    warnings_and_errors: list[RowLogEntry] = field(default_factory=list)


def _strict_decimal(raw: Any, field_name: str) -> Decimal:
    if raw is None or isinstance(raw, bool):
        raise ValueError(f"Missing decimal value for '{field_name}'.")
    if isinstance(raw, float):
        raise ValueError(f"Binary float not permitted for '{field_name}'; expected decimal string.")
    text = str(raw).strip()
    if not text:
        raise ValueError(f"Empty decimal value for '{field_name}'.")
    try:
        return Decimal(text)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid decimal value for '{field_name}'.") from exc


def _parse_bool(raw: Any, field_name: str) -> bool:
    if isinstance(raw, bool):
        return raw
    text = str(raw).strip().lower()
    if text in ("true", "yes", "1"):
        return True
    if text in ("false", "no", "0"):
        return False
    raise ValueError(f"Invalid boolean for '{field_name}'.")


def _parse_iso_date(raw: Any, field_name: str) -> date:
    text = str(raw or "").strip()
    for fmt in ("%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Invalid date for '{field_name}'.")


def _parse_iso_datetime(raw: Any) -> datetime:
    text = str(raw or "").strip()
    if not text:
        return timezone.now()
    dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt)
    return dt


def _import_structured_payload(
    *,
    source_name: str,
    accounts_rows: list[dict[str, Any]],
    goals_rows: list[dict[str, Any]],
    transactions_rows: list[dict[str, Any]],
    fx_rows: list[dict[str, Any]],
    scheduled_rows: list[dict[str, Any]] | None = None,
    category_cap_rows: list[dict[str, Any]] | None = None,
    net_worth_floor_raw: Any | None,
    dry_run: bool,
) -> ImportReport:
    """Import Finance Tracker export data (JSON or CSV ZIP) atomically and idempotently."""
    report = ImportReport(source_name=source_name, dry_run=dry_run)
    valid_currencies = set(Currency.values)
    valid_account_types = set(AccountType.values)
    valid_txn_types = set(TransactionType.values)
    valid_fx_sources = set(FxRateSource.values)
    valid_sched_types = set(ScheduledTransactionType.values)
    valid_sched_freqs = set(ScheduledFrequency.values)
    valid_posting_modes = set(ScheduledPostingMode.values)

    with transaction.atomic():
        batch = ImportBatch.objects.create(
            source_name=source_name,
            dry_run=dry_run,
        )
        pending_logs: list[ImportRowLog] = []

        def record(
            source_file: str,
            row_number: int,
            row_status: str,
            message: str,
        ) -> None:
            report.row_logs.append(
                RowLogEntry(
                    source_file=source_file,
                    row_number=row_number,
                    status=row_status,
                    message=message,
                )
            )
            if row_status == ImportRowStatus.ACCEPTED:
                report.rows_accepted += 1
            elif row_status == ImportRowStatus.REJECTED:
                report.rows_rejected += 1
            elif row_status == ImportRowStatus.SKIPPED:
                report.rows_skipped += 1
            elif row_status == ImportRowStatus.WARNING:
                report.warning_count += 1

            pending_logs.append(
                ImportRowLog(
                    batch=batch,
                    source_file=source_file,
                    row_number=row_number,
                    status=row_status,
                    message=message,
                    raw_payload={},
                )
            )

        # Optional settings update
        if net_worth_floor_raw not in (None, ""):
            try:
                floor_val = _strict_decimal(net_worth_floor_raw, "net_worth_floor_cop")
                if floor_val < Decimal("0"):
                    raise ValueError("net_worth_floor_cop must be non-negative.")
                settings_obj = FinanceSettings.get_solo()
                settings_obj.net_worth_floor_cop = floor_val
                settings_obj.save()
            except ValueError as exc:
                record("settings", 1, ImportRowStatus.WARNING, str(exc))

        # 1. Accounts
        accounts_by_name: dict[str, Account] = {a.name: a for a in Account.objects.all()}
        for idx, row in enumerate(accounts_rows, start=1):
            report.rows_read += 1
            try:
                name = str(row.get("name", "")).strip()
                if not name:
                    raise ValueError("Account name is required.")
                if name in accounts_by_name:
                    record("accounts", idx, ImportRowStatus.SKIPPED, "Account already exists.")
                    continue
                account_type = str(row.get("account_type", "")).strip()
                if account_type not in valid_account_types:
                    raise ValueError(f"Unsupported account_type '{account_type}'.")
                currency = str(row.get("currency", "")).strip()
                if currency not in valid_currencies:
                    raise ValueError(f"Unsupported currency '{currency}'.")
                opening_balance = _strict_decimal(
                    row.get("opening_balance", "0.00"), "opening_balance"
                )
                is_available = _parse_bool(row.get("is_available", True), "is_available")
                include_in_nw = _parse_bool(
                    row.get("include_in_net_worth", True), "include_in_net_worth"
                )
                is_active = _parse_bool(row.get("is_active", True), "is_active")
                display_order = int(row.get("display_order", idx - 1) or 0)

                acc = Account(
                    name=name,
                    account_type=account_type,
                    currency=currency,
                    opening_balance=opening_balance,
                    is_available=is_available,
                    include_in_net_worth=include_in_nw,
                    is_active=is_active,
                    display_order=display_order,
                )
                acc.full_clean()
                with transaction.atomic():
                    acc.save()
                accounts_by_name[acc.name] = acc
                record("accounts", idx, ImportRowStatus.ACCEPTED, "Account imported.")
            except (ValueError, ValidationError, IntegrityError) as exc:
                record("accounts", idx, ImportRowStatus.REJECTED, str(exc))

        # 2. Goals
        goals_by_name: dict[str, Goal] = {g.name: g for g in Goal.objects.all()}
        for idx, row in enumerate(goals_rows, start=1):
            report.rows_read += 1
            try:
                name = str(row.get("name", "")).strip()
                if not name:
                    raise ValueError("Goal name is required.")
                if name in goals_by_name:
                    record("goals", idx, ImportRowStatus.SKIPPED, "Goal already exists.")
                    continue
                target_amount = _strict_decimal(row.get("target_amount"), "target_amount")
                if target_amount <= Decimal("0"):
                    raise ValueError("Goal target_amount must be positive.")
                currency = str(row.get("currency", "")).strip()
                if currency not in valid_currencies:
                    raise ValueError(f"Unsupported currency '{currency}'.")
                deadline = _parse_iso_date(row.get("deadline"), "deadline")
                icon = str(row.get("icon") or "").strip().lower()
                if icon and icon not in GOAL_ICON_SLUGS:
                    raise ValueError(f"Unsupported goal icon '{icon}'.")
                color = str(row.get("color") or "").strip().lower()
                if color and color not in GOAL_COLOR_SLUGS:
                    raise ValueError(f"Unsupported goal color '{color}'.")

                goal = Goal(
                    name=name,
                    target_amount=target_amount,
                    currency=currency,
                    deadline=deadline,
                    icon=icon,
                    color=color,
                )
                goal.full_clean()
                with transaction.atomic():
                    goal.save()
                goals_by_name[goal.name] = goal
                record("goals", idx, ImportRowStatus.ACCEPTED, "Goal imported.")
            except (ValueError, ValidationError, IntegrityError) as exc:
                record("goals", idx, ImportRowStatus.REJECTED, str(exc))

        # 3. FX Rates (optional)
        for idx, row in enumerate(fx_rows, start=1):
            report.rows_read += 1
            try:
                pair = str(row.get("pair", "USD/COP")).strip() or "USD/COP"
                rate = _strict_decimal(row.get("rate"), "rate")
                if rate <= Decimal("0"):
                    raise ValueError("FX rate must be positive.")
                observed_at = _parse_iso_datetime(row.get("observed_at"))
                source = str(row.get("source", FxRateSource.CSV_BASELINE)).strip()
                if source not in valid_fx_sources:
                    source = FxRateSource.CSV_BASELINE
                is_override = _parse_bool(
                    row.get("is_manual_override", False), "is_manual_override"
                )
                is_active = _parse_bool(row.get("is_active", True), "is_active")

                exists = FxRate.objects.filter(
                    pair=pair,
                    rate=rate,
                    observed_at=observed_at,
                    source=source,
                    is_manual_override=is_override,
                ).exists()
                if exists:
                    record("fx_rates", idx, ImportRowStatus.SKIPPED, "FX rate already exists.")
                    continue
                fx = FxRate(
                    pair=pair,
                    rate=rate,
                    observed_at=observed_at,
                    source=source,
                    is_manual_override=is_override,
                    is_active=is_active,
                )
                fx.full_clean()
                with transaction.atomic():
                    fx.save()
                record("fx_rates", idx, ImportRowStatus.ACCEPTED, "FX rate imported.")
            except (ValueError, ValidationError, IntegrityError) as exc:
                record("fx_rates", idx, ImportRowStatus.REJECTED, str(exc))

        # 4. Transactions
        existing_keys = set(
            Transaction.objects.exclude(source_row_key="").values_list("source_row_key", flat=True)
        )
        for idx, row in enumerate(transactions_rows, start=1):
            report.rows_read += 1
            try:
                source_key = str(row.get("source_row_key") or "").strip()
                if source_key and source_key in existing_keys:
                    record(
                        "transactions", idx, ImportRowStatus.SKIPPED, "Transaction already exists."
                    )
                    continue

                txn_date = _parse_iso_date(row.get("date"), "date")
                txn_type = str(row.get("transaction_type", "")).strip()
                if txn_type not in valid_txn_types:
                    raise ValueError(f"Unsupported transaction_type '{txn_type}'.")
                currency = str(row.get("currency", "")).strip()
                if currency not in valid_currencies:
                    raise ValueError(f"Unsupported currency '{currency}'.")
                amount = _strict_decimal(row.get("amount"), "amount")
                if amount <= Decimal("0"):
                    raise ValueError("Transaction amount must be positive.")

                fx_raw = row.get("fx_rate")
                fx_rate: Decimal | None = None
                if fx_raw not in (None, ""):
                    fx_rate = _strict_decimal(fx_raw, "fx_rate")
                    if fx_rate <= Decimal("0"):
                        raise ValueError("Transaction fx_rate must be positive.")

                from_name = str(row.get("from_account") or "").strip()
                to_name = str(row.get("to_account") or "").strip()
                goal_name = str(row.get("goal") or "").strip()

                from_acc = None
                if from_name:
                    from_acc = accounts_by_name.get(from_name)
                    if from_acc is None:
                        raise ValueError(f"Unknown from_account '{from_name}'.")

                to_acc = None
                if to_name:
                    to_acc = accounts_by_name.get(to_name)
                    if to_acc is None:
                        raise ValueError(f"Unknown to_account '{to_name}'.")

                goal_obj = None
                if goal_name:
                    goal_obj = goals_by_name.get(goal_name)
                    if goal_obj is None:
                        raise ValueError(f"Unknown goal '{goal_name}'.")

                category = str(row.get("category") or "").strip()
                description = str(row.get("description") or "").strip()
                transfer_id = str(row.get("transfer_id") or "").strip()

                # Fallback idempotency check when source_row_key is blank
                if not source_key:
                    duplicate = Transaction.objects.filter(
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
                    ).exists()
                    if duplicate:
                        record(
                            "transactions",
                            idx,
                            ImportRowStatus.SKIPPED,
                            "Identical transaction already exists.",
                        )
                        continue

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
                if source_key:
                    existing_keys.add(source_key)
                record("transactions", idx, ImportRowStatus.ACCEPTED, "Transaction imported.")
            except (ValueError, ValidationError, IntegrityError) as exc:
                record("transactions", idx, ImportRowStatus.REJECTED, str(exc))

        # 5. Scheduled Transactions (optional — backward-compatible with older backups)
        for idx, row in enumerate(scheduled_rows or [], start=1):
            report.rows_read += 1
            try:
                name = str(row.get("name", "")).strip()
                if not name:
                    raise ValueError("Scheduled rule name is required.")
                txn_type = str(row.get("transaction_type", "")).strip()
                if txn_type not in valid_sched_types:
                    raise ValueError(f"Unsupported scheduled transaction_type '{txn_type}'.")
                currency = str(row.get("currency", "")).strip()
                if currency not in valid_currencies:
                    raise ValueError(f"Unsupported currency '{currency}'.")
                amount = _strict_decimal(row.get("amount"), "amount")
                if amount <= Decimal("0"):
                    raise ValueError("Scheduled amount must be positive.")

                fx_raw = row.get("fx_rate")
                fx_rate = None
                if fx_raw not in (None, ""):
                    fx_rate = _strict_decimal(fx_raw, "fx_rate")
                    if fx_rate <= Decimal("0"):
                        raise ValueError("Scheduled fx_rate must be positive.")

                freq = str(row.get("frequency", "")).strip()
                if freq not in valid_sched_freqs:
                    raise ValueError(f"Unsupported frequency '{freq}'.")
                posting_mode = str(row.get("posting_mode", ScheduledPostingMode.CONFIRM)).strip()
                if posting_mode not in valid_posting_modes:
                    raise ValueError(f"Unsupported posting_mode '{posting_mode}'.")

                start_date = _parse_iso_date(row.get("start_date"), "start_date")
                end_raw = row.get("end_date")
                end_date = (
                    _parse_iso_date(end_raw, "end_date") if end_raw not in (None, "") else None
                )
                next_raw = row.get("next_run_date")
                next_run_date = (
                    _parse_iso_date(next_raw, "next_run_date")
                    if next_raw not in (None, "")
                    else None
                )

                dom_raw = row.get("day_of_month")
                day_of_month = int(dom_raw) if dom_raw not in (None, "") else None
                dom2_raw = row.get("second_day_of_month")
                second_day_of_month = int(dom2_raw) if dom2_raw not in (None, "") else None

                from_name = str(row.get("from_account") or "").strip()
                to_name = str(row.get("to_account") or "").strip()
                goal_name = str(row.get("goal") or "").strip()

                from_acc = accounts_by_name.get(from_name) if from_name else None
                if from_name and from_acc is None:
                    raise ValueError(f"Unknown from_account '{from_name}'.")
                to_acc = accounts_by_name.get(to_name) if to_name else None
                if to_name and to_acc is None:
                    raise ValueError(f"Unknown to_account '{to_name}'.")
                goal_obj = goals_by_name.get(goal_name) if goal_name else None
                if goal_name and goal_obj is None:
                    raise ValueError(f"Unknown goal '{goal_name}'.")

                is_active = _parse_bool(row.get("is_active", True), "is_active")
                category = str(row.get("category") or "").strip()
                description = str(row.get("description") or "").strip()

                duplicate = ScheduledTransaction.objects.filter(
                    name=name,
                    transaction_type=txn_type,
                    frequency=freq,
                    start_date=start_date,
                    amount=amount,
                    currency=currency,
                ).exists()
                if duplicate:
                    record(
                        "scheduled_transactions",
                        idx,
                        ImportRowStatus.SKIPPED,
                        "Scheduled rule already exists.",
                    )
                    continue

                rule = ScheduledTransaction(
                    name=name,
                    transaction_type=txn_type,
                    from_account=from_acc,
                    to_account=to_acc,
                    category="" if txn_type == ScheduledTransactionType.TRANSFER else category,
                    goal=goal_obj,
                    description=description,
                    amount=amount,
                    currency=currency,
                    fx_rate=fx_rate,
                    frequency=freq,
                    day_of_month=day_of_month,
                    second_day_of_month=second_day_of_month,
                    start_date=start_date,
                    next_run_date=next_run_date,
                    end_date=end_date,
                    posting_mode=posting_mode,
                    is_active=is_active,
                )
                validate_scheduled_rule(rule)
                if rule.next_run_date is None and rule.is_active:
                    rule.next_run_date = compute_initial_next_run_date(rule)
                rule.full_clean()
                with transaction.atomic():
                    rule.save()
                record(
                    "scheduled_transactions",
                    idx,
                    ImportRowStatus.ACCEPTED,
                    "Scheduled rule imported.",
                )
            except (ValueError, ValidationError, IntegrityError) as exc:
                record("scheduled_transactions", idx, ImportRowStatus.REJECTED, str(exc))

        # 6. Category Caps (optional — backward-compatible with older backups)
        existing_cap_keys = {
            cat.strip().lower() for cat in CategoryCap.objects.values_list("category", flat=True)
        }
        for idx, row in enumerate(category_cap_rows or [], start=1):
            report.rows_read += 1
            try:
                category = str(row.get("category", "")).strip()
                if not category:
                    raise ValueError("Category cap name is required.")
                lower_cat = category.lower()
                if lower_cat in existing_cap_keys:
                    record(
                        "category_caps",
                        idx,
                        ImportRowStatus.SKIPPED,
                        "Category cap already exists.",
                    )
                    continue
                monthly_limit = _strict_decimal(row.get("monthly_limit_cop"), "monthly_limit_cop")
                if monthly_limit <= Decimal("0"):
                    raise ValueError("Category cap monthly_limit_cop must be positive.")

                cap = CategoryCap(category=category, monthly_limit_cop=monthly_limit)
                cap.full_clean()
                with transaction.atomic():
                    cap.save()
                existing_cap_keys.add(lower_cat)
                record("category_caps", idx, ImportRowStatus.ACCEPTED, "Category cap imported.")
            except (ValueError, ValidationError, IntegrityError) as exc:
                record("category_caps", idx, ImportRowStatus.REJECTED, str(exc))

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


def _read_csv_dicts(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def _is_export_csv_dir(directory: Path) -> bool:
    """Detect Finance Tracker's own CSV export bundle (snake_case headers)."""
    accounts_csv = directory / "accounts.csv"
    if not accounts_csv.exists():
        return False
    with accounts_csv.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.reader(f)
        header = next(reader, [])
    normalized = {h.strip().lower() for h in header}
    return {"name", "account_type", "opening_balance"}.issubset(normalized)


def _safe_extract_zip(raw_bytes: bytes, dest_dir: Path) -> None:
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes))
    except zipfile.BadZipFile as exc:
        raise UiImportError("Uploaded file is not a valid ZIP archive.") from exc

    with zf:
        total_uncompressed = 0
        for info in zf.infolist():
            if info.is_dir():
                continue
            # Reject Zip Slip / absolute paths
            member_path = Path(info.filename)
            if member_path.is_absolute() or ".." in member_path.parts:
                raise UiImportError("ZIP archive contains an unsafe file path.")
            total_uncompressed += info.file_size
            if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                raise UiImportError("ZIP archive exceeds maximum allowed uncompressed size.")
            ext = member_path.suffix.lower()
            if ext not in (".csv", ".json"):
                continue
            target = (dest_dir / member_path.name).resolve()
            if not str(target).startswith(str(dest_dir.resolve())):
                raise UiImportError("ZIP archive contains an unsafe file path.")
            target.write_bytes(zf.read(info))


def import_uploaded_file(
    *,
    filename: str,
    raw_bytes: bytes,
    dry_run: bool = True,
) -> UiImportResult:
    """Validate and import an uploaded JSON backup or CSV ZIP bundle (workbook or app export)."""
    if not raw_bytes:
        raise UiImportError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise UiImportError("Uploaded file exceeds the 10 MB limit.")

    lower_name = (filename or "").strip().lower()

    # 1. JSON export format
    if lower_name.endswith(".json") or raw_bytes.lstrip().startswith(b"{"):
        try:
            payload = json.loads(raw_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise UiImportError("Invalid UTF-8 JSON file.") from exc
        if not isinstance(payload, dict):
            raise UiImportError("JSON root must be an object.")
        if not any(k in payload for k in ("accounts", "goals", "transactions")):
            raise UiImportError("JSON does not contain expected accounts/goals/transactions keys.")

        settings_block = payload.get("settings") or {}
        report = _import_structured_payload(
            source_name=Path(filename or "backup.json").name,
            accounts_rows=list(payload.get("accounts") or []),
            goals_rows=list(payload.get("goals") or []),
            transactions_rows=list(payload.get("transactions") or []),
            fx_rows=list(payload.get("fx_rates") or []),
            scheduled_rows=list(payload.get("scheduled_transactions") or []),
            category_cap_rows=list(payload.get("category_caps") or []),
            net_worth_floor_raw=(
                settings_block.get("net_worth_floor_cop")
                if isinstance(settings_block, dict)
                else None
            ),
            dry_run=dry_run,
        )
        return _finalize_result("finance_tracker_json", report)

    # 2. ZIP bundle (either Finance Tracker export ZIP or Google Sheets workbook CSV ZIP)
    if lower_name.endswith(".zip") or raw_bytes[:2] == b"PK":
        with tempfile.TemporaryDirectory(prefix="ft_ui_import_") as tmp:
            tmp_path = Path(tmp)
            _safe_extract_zip(raw_bytes, tmp_path)

            if _is_export_csv_dir(tmp_path):
                metadata_path = tmp_path / "metadata.json"
                floor_raw = None
                if metadata_path.exists():
                    try:
                        meta = json.loads(metadata_path.read_text(encoding="utf-8"))
                        floor_raw = (meta.get("settings") or {}).get("net_worth_floor_cop")
                    except (ValueError, OSError):
                        floor_raw = None

                report = _import_structured_payload(
                    source_name=Path(filename or "export.zip").name,
                    accounts_rows=(
                        _read_csv_dicts(tmp_path / "accounts.csv")
                        if (tmp_path / "accounts.csv").exists()
                        else []
                    ),
                    goals_rows=(
                        _read_csv_dicts(tmp_path / "goals.csv")
                        if (tmp_path / "goals.csv").exists()
                        else []
                    ),
                    transactions_rows=(
                        _read_csv_dicts(tmp_path / "transactions.csv")
                        if (tmp_path / "transactions.csv").exists()
                        else []
                    ),
                    fx_rows=(
                        _read_csv_dicts(tmp_path / "fx_rates.csv")
                        if (tmp_path / "fx_rates.csv").exists()
                        else []
                    ),
                    scheduled_rows=(
                        _read_csv_dicts(tmp_path / "scheduled_transactions.csv")
                        if (tmp_path / "scheduled_transactions.csv").exists()
                        else []
                    ),
                    category_cap_rows=(
                        _read_csv_dicts(tmp_path / "category_caps.csv")
                        if (tmp_path / "category_caps.csv").exists()
                        else []
                    ),
                    net_worth_floor_raw=floor_raw,
                    dry_run=dry_run,
                )
                return _finalize_result("finance_tracker_csv_zip", report)

            try:
                report = import_workbook(tmp_path, dry_run=dry_run)
            except FileNotFoundError as exc:
                raise UiImportError(
                    "ZIP archive must contain Accounts.csv, Goals.csv, and Transactions.csv "
                    "(or a Finance Tracker CSV export bundle)."
                ) from exc
            return _finalize_result("google_sheets_csv_zip", report)

    raise UiImportError("Unsupported file type. Upload a .json backup or a .zip CSV bundle.")


def _finalize_result(detected_format: str, report: ImportReport) -> UiImportResult:
    issues = [
        entry
        for entry in report.row_logs
        if entry.status in (ImportRowStatus.WARNING, ImportRowStatus.REJECTED)
    ]
    truncated = len(issues) > 100
    return UiImportResult(
        detected_format=detected_format,
        report=report,
        truncated_logs=truncated,
        warnings_and_errors=issues[:100],
    )
