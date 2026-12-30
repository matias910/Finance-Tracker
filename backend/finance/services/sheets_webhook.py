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


def _serialize_transaction_row(txn: Transaction) -> dict[str, str]:
    """Serialize a Transaction to the Google Sheets mirror webhook row shape."""
    return {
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


def notify_sheets_new_transactions(transactions: list[Transaction]) -> None:
    """Schedule a non-blocking webhook POST for newly created transactions after DB commit.

    Complete no-op if SHEETS_WEBHOOK_URL or SHEETS_WEBHOOK_SECRET is blank or transactions is empty.
    """
    if not transactions:
        return

    url = str(getattr(settings, "SHEETS_WEBHOOK_URL", "") or "").strip()
    secret = str(getattr(settings, "SHEETS_WEBHOOK_SECRET", "") or "").strip()
    if not url or not secret:
        return

    rows = [_serialize_transaction_row(txn) for txn in transactions]
    payload: dict[str, Any] = {
        "secret": secret,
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
