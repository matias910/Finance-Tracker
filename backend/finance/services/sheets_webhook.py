from __future__ import annotations

import json
import logging
import threading
import urllib.error
import urllib.request
from typing import Any

from django.conf import settings
from django.db import transaction as db_transaction

from finance.models import Transaction

logger = logging.getLogger(__name__)

WEBHOOK_TIMEOUT_SECONDS = 5


def serialize_transaction_row(txn: Transaction) -> dict[str, str]:
    """Serialize a Transaction to the Google Sheets mirror webhook row shape."""
    return {
        "app_id": str(txn.id),
        "date": txn.date.isoformat(),
        "transaction_type": str(txn.transaction_type),
        "from_account": txn.from_account.name if txn.from_account is not None else "",
        "to_account": txn.to_account.name if txn.to_account is not None else "",
        "category": txn.category or "",
        "description": txn.description or "",
        "amount": str(txn.amount),
        "currency": str(txn.currency),
        "goal": txn.goal.name if txn.goal is not None else "",
        "fx_rate": str(txn.fx_rate) if txn.fx_rate is not None else "",
        "transfer_id": txn.transfer_id or "",
    }


_serialize_transaction_row = serialize_transaction_row


def _post_webhook_payload(url: str, payload_bytes: bytes, row_count: int) -> None:
    """Deliver serialized transaction rows to the configured webhook with sanitized error logs."""
    request = urllib.request.Request(
        url,
        data=payload_bytes,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "FinanceTracker/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=WEBHOOK_TIMEOUT_SECONDS) as response:
            status_code = getattr(response, "status", 200)
            if status_code < 200 or status_code >= 300:
                logger.warning(
                    "Sheets webhook returned non-2xx for %d row(s): HTTP %s",
                    row_count,
                    status_code,
                )
    except urllib.error.HTTPError as exc:
        logger.warning(
            "Sheets webhook failed for %d row(s): HTTP %s",
            row_count,
            exc.code,
        )
    except Exception as exc:
        logger.warning(
            "Sheets webhook failed for %d row(s): %s",
            row_count,
            type(exc).__name__,
        )


def _schedule_sheets_webhook(action: str, rows: list[dict[str, Any]]) -> None:
    """Schedule a non-blocking webhook POST for the given action and rows after DB commit.

    Complete no-op if SHEETS_WEBHOOK_URL or SHEETS_WEBHOOK_SECRET is blank or rows is empty.
    """
    if not rows:
        return

    url = str(getattr(settings, "SHEETS_WEBHOOK_URL", "") or "").strip()
    secret = str(getattr(settings, "SHEETS_WEBHOOK_SECRET", "") or "").strip()
    if not url or not secret:
        return

    payload: dict[str, Any] = {
        "secret": secret,
        "action": action,
        "rows": rows,
    }
    payload_bytes = json.dumps(payload).encode("utf-8")
    row_count = len(rows)

    def _dispatch() -> None:
        thread = threading.Thread(
            target=_post_webhook_payload,
            args=(url, payload_bytes, row_count),
            name="sheets-webhook",
            daemon=True,
        )
        thread.start()

    db_transaction.on_commit(_dispatch)


def notify_sheets_new_transactions(transactions: list[Transaction]) -> None:
    """Schedule a non-blocking webhook POST for newly created transactions after DB commit."""
    if not transactions:
        return
    rows: list[dict[str, Any]] = [serialize_transaction_row(txn) for txn in transactions]
    _schedule_sheets_webhook("create", rows)


def notify_sheets_updated_transactions(
    transactions: list[Transaction],
    previous_snapshots: list[dict[str, Any]] | None = None,
) -> None:
    """Schedule a non-blocking webhook POST for updated transactions after DB commit.

    Attaches ``match`` with the pre-update snapshot when provided so older pre-ID Sheet rows
    can still be matched safely.
    """
    if not transactions:
        return
    rows: list[dict[str, Any]] = []
    for idx, txn in enumerate(transactions):
        row: dict[str, Any] = dict(serialize_transaction_row(txn))
        if previous_snapshots is not None and idx < len(previous_snapshots):
            prev = previous_snapshots[idx]
            if prev:
                row["match"] = prev
        rows.append(row)
    _schedule_sheets_webhook("update", rows)


def notify_sheets_deleted_transactions(snapshots: list[dict[str, Any]]) -> None:
    """Schedule a non-blocking webhook POST for deleted transactions after DB commit.

    Callers must serialize snapshots BEFORE calling ``txn.delete()``.
    """
    if not snapshots:
        return
    _schedule_sheets_webhook("delete", list(snapshots))


def is_sheets_webhook_configured() -> bool:
    """Return True if both SHEETS_WEBHOOK_URL and SHEETS_WEBHOOK_SECRET are non-empty."""
    url = str(getattr(settings, "SHEETS_WEBHOOK_URL", "") or "").strip()
    secret = str(getattr(settings, "SHEETS_WEBHOOK_SECRET", "") or "").strip()
    return bool(url and secret)


def send_sheets_test_ping() -> dict[str, Any]:
    """Send a lightweight empty-rows ping to verify the Google Sheets webhook.

    Follows redirects (e.g. Google Apps Script 302) and verifies JSON ``ok is True``.
    Never exposes the webhook URL or secret in responses or logs.
    """
    url = str(getattr(settings, "SHEETS_WEBHOOK_URL", "") or "").strip()
    secret = str(getattr(settings, "SHEETS_WEBHOOK_SECRET", "") or "").strip()
    if not url or not secret:
        return {
            "configured": False,
            "ok": False,
            "status_code": None,
            "detail": "Google Sheets webhook is not configured.",
        }

    payload_bytes = json.dumps({"secret": secret, "rows": []}).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=payload_bytes,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "FinanceTracker/1.0",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=WEBHOOK_TIMEOUT_SECONDS) as response:
            status_code = int(getattr(response, "status", 200))
            raw_body = response.read(65536).decode("utf-8", errors="replace")
            if status_code < 200 or status_code >= 300:
                logger.warning("Sheets test ping returned non-2xx: HTTP %s", status_code)
                return {
                    "configured": True,
                    "ok": False,
                    "status_code": status_code,
                    "detail": f"Webhook returned HTTP {status_code}.",
                }
            try:
                data = json.loads(raw_body)
            except json.JSONDecodeError:
                logger.warning("Sheets test ping returned non-JSON response")
                return {
                    "configured": True,
                    "ok": False,
                    "status_code": status_code,
                    "detail": "Webhook returned a non-JSON response.",
                }

            if isinstance(data, dict) and data.get("ok") is True:
                return {
                    "configured": True,
                    "ok": True,
                    "status_code": status_code,
                    "detail": "Google Sheets webhook responded OK.",
                }

            logger.warning("Sheets test ping returned ok=false")
            return {
                "configured": True,
                "ok": False,
                "status_code": status_code,
                "detail": "Webhook rejected the ping (check secret or Apps Script deployment).",
            }
    except urllib.error.HTTPError as exc:
        logger.warning("Sheets test ping failed: HTTP %s", exc.code)
        return {
            "configured": True,
            "ok": False,
            "status_code": int(exc.code),
            "detail": f"Webhook returned HTTP {exc.code}.",
        }
    except Exception as exc:
        logger.warning("Sheets test ping failed: %s", type(exc).__name__)
        return {
            "configured": True,
            "ok": False,
            "status_code": None,
            "detail": "Could not reach the Google Sheets webhook.",
        }
