from __future__ import annotations

import csv
import io
import json
import zipfile
from typing import Any

from django.utils import timezone

from finance.models import (
    Account,
    CategoryCap,
    FinanceSettings,
    FxRate,
    Goal,
    ScheduledTransaction,
    Transaction,
)


def build_export_payload() -> dict[str, Any]:
    """Build a complete, lossless JSON-serializable export of all financial records.

    All monetary amounts and FX rates are serialized as exact decimal strings (never floats).
    """
    exported_at = timezone.now().isoformat()
    settings_obj = FinanceSettings.get_solo()

    accounts = [
        {
            "id": acct.id,
            "name": acct.name,
            "account_type": acct.account_type,
            "currency": acct.currency,
            "opening_balance": str(acct.opening_balance),
            "is_available": acct.is_available,
            "include_in_net_worth": acct.include_in_net_worth,
            "is_active": acct.is_active,
            "display_order": acct.display_order,
        }
        for acct in Account.objects.all().order_by("display_order", "id")
    ]

    goals = [
        {
            "id": goal.id,
            "name": goal.name,
            "target_amount": str(goal.target_amount),
            "currency": goal.currency,
            "deadline": goal.deadline.isoformat(),
            "icon": goal.icon,
            "color": goal.color,
        }
        for goal in Goal.objects.all().order_by("deadline", "id")
    ]

    transactions = [
        {
            "id": txn.id,
            "date": txn.date.isoformat(),
            "transaction_type": txn.transaction_type,
            "from_account_id": txn.from_account_id,
            "from_account": txn.from_account.name if txn.from_account else "",
            "to_account_id": txn.to_account_id,
            "to_account": txn.to_account.name if txn.to_account else "",
            "category": txn.category,
            "description": txn.description,
            "amount": str(txn.amount),
            "currency": txn.currency,
            "goal_id": txn.goal_id,
            "goal": txn.goal.name if txn.goal else "",
            "fx_rate": str(txn.fx_rate) if txn.fx_rate is not None else None,
            "transfer_id": txn.transfer_id,
            "source_row_key": txn.source_row_key,
        }
        for txn in Transaction.objects.select_related(
            "from_account",
            "to_account",
            "goal",
        ).order_by("date", "id")
    ]

    fx_rates = [
        {
            "id": fx.id,
            "pair": fx.pair,
            "rate": str(fx.rate),
            "observed_at": fx.observed_at.isoformat(),
            "source": fx.source,
            "is_manual_override": fx.is_manual_override,
            "is_active": fx.is_active,
        }
        for fx in FxRate.objects.all().order_by("-observed_at", "-id")
    ]

    scheduled_transactions = [
        {
            "id": rule.id,
            "name": rule.name,
            "transaction_type": rule.transaction_type,
            "from_account_id": rule.from_account_id,
            "from_account": rule.from_account.name if rule.from_account else "",
            "to_account_id": rule.to_account_id,
            "to_account": rule.to_account.name if rule.to_account else "",
            "category": rule.category,
            "goal_id": rule.goal_id,
            "goal": rule.goal.name if rule.goal else "",
            "description": rule.description,
            "amount": str(rule.amount),
            "currency": rule.currency,
            "fx_rate": str(rule.fx_rate) if rule.fx_rate is not None else None,
            "frequency": rule.frequency,
            "day_of_month": rule.day_of_month,
            "second_day_of_month": rule.second_day_of_month,
            "start_date": rule.start_date.isoformat(),
            "next_run_date": rule.next_run_date.isoformat() if rule.next_run_date else None,
            "end_date": rule.end_date.isoformat() if rule.end_date else None,
            "posting_mode": rule.posting_mode,
            "is_active": rule.is_active,
        }
        for rule in ScheduledTransaction.objects.select_related(
            "from_account",
            "to_account",
            "goal",
        ).order_by("id")
    ]

    category_caps = [
        {
            "id": cap.id,
            "category": cap.category,
            "monthly_limit_cop": str(cap.monthly_limit_cop),
        }
        for cap in CategoryCap.objects.all().order_by("category", "id")
    ]

    return {
        "schema_version": 1,
        "exported_at": exported_at,
        "settings": {
            "net_worth_floor_cop": str(settings_obj.net_worth_floor_cop),
        },
        "counts": {
            "accounts": len(accounts),
            "goals": len(goals),
            "transactions": len(transactions),
            "fx_rates": len(fx_rates),
            "scheduled_transactions": len(scheduled_transactions),
            "category_caps": len(category_caps),
        },
        "accounts": accounts,
        "goals": goals,
        "transactions": transactions,
        "fx_rates": fx_rates,
        "scheduled_transactions": scheduled_transactions,
        "category_caps": category_caps,
    }


def _rows_to_csv_bytes(fieldnames: list[str], rows: list[dict[str, Any]]) -> bytes:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=fieldnames, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        serialized = {key: "" if row.get(key) is None else str(row.get(key)) for key in fieldnames}
        writer.writerow(serialized)
    return buffer.getvalue().encode("utf-8")


def build_export_csv_zip() -> bytes:
    """Build a portable UTF-8 ZIP bundle containing CSVs for all tables plus metadata.json."""
    payload = build_export_payload()
    zip_buffer = io.BytesIO()

    with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "accounts.csv",
            _rows_to_csv_bytes(
                [
                    "id",
                    "name",
                    "account_type",
                    "currency",
                    "opening_balance",
                    "is_available",
                    "include_in_net_worth",
                    "is_active",
                    "display_order",
                ],
                payload["accounts"],
            ),
        )
        zf.writestr(
            "goals.csv",
            _rows_to_csv_bytes(
                ["id", "name", "target_amount", "currency", "deadline", "icon", "color"],
                payload["goals"],
            ),
        )
        zf.writestr(
            "transactions.csv",
            _rows_to_csv_bytes(
                [
                    "id",
                    "date",
                    "transaction_type",
                    "from_account_id",
                    "from_account",
                    "to_account_id",
                    "to_account",
                    "category",
                    "description",
                    "amount",
                    "currency",
                    "goal_id",
                    "goal",
                    "fx_rate",
                    "transfer_id",
                    "source_row_key",
                ],
                payload["transactions"],
            ),
        )
        zf.writestr(
            "fx_rates.csv",
            _rows_to_csv_bytes(
                [
                    "id",
                    "pair",
                    "rate",
                    "observed_at",
                    "source",
                    "is_manual_override",
                    "is_active",
                ],
                payload["fx_rates"],
            ),
        )
        zf.writestr(
            "scheduled_transactions.csv",
            _rows_to_csv_bytes(
                [
                    "id",
                    "name",
                    "transaction_type",
                    "from_account_id",
                    "from_account",
                    "to_account_id",
                    "to_account",
                    "category",
                    "goal_id",
                    "goal",
                    "description",
                    "amount",
                    "currency",
                    "fx_rate",
                    "frequency",
                    "day_of_month",
                    "second_day_of_month",
                    "start_date",
                    "next_run_date",
                    "end_date",
                    "posting_mode",
                    "is_active",
                ],
                payload["scheduled_transactions"],
            ),
        )
        zf.writestr(
            "category_caps.csv",
            _rows_to_csv_bytes(
                ["id", "category", "monthly_limit_cop"],
                payload["category_caps"],
            ),
        )
        metadata = {
            "schema_version": payload["schema_version"],
            "exported_at": payload["exported_at"],
            "settings": payload["settings"],
            "counts": payload["counts"],
        }
        zf.writestr("metadata.json", json.dumps(metadata, indent=2) + "\n")

    return zip_buffer.getvalue()
