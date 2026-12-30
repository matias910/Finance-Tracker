from __future__ import annotations

import json
import logging
import threading
import urllib.error
from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from finance.models import (
    Account,
    AccountType,
    Currency,
    FxRate,
    FxRateSource,
    Goal,
)
from finance.services.sheets_webhook import WEBHOOK_TIMEOUT_SECONDS, notify_sheets_new_transactions


def _make_mock_response(status_code: int = 200) -> MagicMock:
    resp = MagicMock()
    resp.status = status_code
    resp.__enter__.return_value = resp
    resp.__exit__.return_value = False
    return resp


def _setup_api_fixtures() -> dict[str, object]:
    user_model = get_user_model()
    user = user_model.objects.create_user(username="owner", password="StrongPassword!123")
    client = APIClient()
    client.force_authenticate(user=user)

    cop_acct = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("5000000.00"),
        is_available=True,
    )
    usd_acct = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.BANK,
        currency=Currency.USD,
        opening_balance=Decimal("1000.00"),
        is_available=False,
    )
    goal = Goal.objects.create(
        name="Japan Trip",
        target_amount=Decimal("2000.00"),
        currency=Currency.USD,
        deadline=date(2027, 6, 1),
    )
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("4000.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
        is_active=True,
    )
    return {
        "client": client,
        "cop_acct": cop_acct,
        "usd_acct": usd_acct,
        "goal": goal,
    }


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("webhook_url", "webhook_secret"),
    [
        ("", ""),
        ("https://script.google.com/macros/s/test/exec", ""),
        ("", "super-secret-token"),
        ("   ", "super-secret-token"),
        ("https://script.google.com/macros/s/test/exec", "   "),
    ],
)
def test_sheets_webhook_noop_when_env_vars_blank(
    settings,
    django_capture_on_commit_callbacks,
    webhook_url: str,
    webhook_secret: str,
):
    settings.SHEETS_WEBHOOK_URL = webhook_url
    settings.SHEETS_WEBHOOK_SECRET = webhook_secret
    fixtures = _setup_api_fixtures()
    client: APIClient = fixtures["client"]  # type: ignore[assignment]
    cop_acct: Account = fixtures["cop_acct"]  # type: ignore[assignment]

    with (
        patch("finance.services.sheets_webhook.urllib.request.urlopen") as mock_urlopen,
        django_capture_on_commit_callbacks(execute=True),
    ):
        resp = client.post(
            "/api/transactions/",
            {
                "date": "2026-12-28",
                "transaction_type": "Expense",
                "from_account": cop_acct.id,
                "category": "Food",
                "description": "Coffee",
                "amount": "15000.00",
                "currency": "COP",
            },
            format="json",
        )

    assert resp.status_code == 201
    mock_urlopen.assert_not_called()


@pytest.mark.django_db
def test_sheets_webhook_empty_list_is_noop(settings, django_capture_on_commit_callbacks):
    settings.SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/test/exec"
    settings.SHEETS_WEBHOOK_SECRET = "secret-123"

    with (
        patch("finance.services.sheets_webhook.urllib.request.urlopen") as mock_urlopen,
        django_capture_on_commit_callbacks(execute=True),
    ):
        notify_sheets_new_transactions([])

    mock_urlopen.assert_not_called()


@pytest.mark.django_db
def test_sheets_webhook_sends_exact_payload_for_single_transaction(
    settings,
    django_capture_on_commit_callbacks,
):
    settings.SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/test/exec"
    settings.SHEETS_WEBHOOK_SECRET = "test-webhook-secret"
    fixtures = _setup_api_fixtures()
    client: APIClient = fixtures["client"]  # type: ignore[assignment]
    usd_acct: Account = fixtures["usd_acct"]  # type: ignore[assignment]
    goal: Goal = fixtures["goal"]  # type: ignore[assignment]

    called = threading.Event()
    captured: dict[str, object] = {}

    def fake_urlopen(req, timeout=None):
        captured["url"] = req.full_url
        captured["method"] = req.get_method()
        captured["content_type"] = req.get_header("Content-type")
        captured["timeout"] = timeout
        captured["body"] = json.loads(req.data.decode("utf-8"))
        captured["is_daemon"] = threading.current_thread().daemon
        called.set()
        return _make_mock_response(200)

    with (
        patch("finance.services.sheets_webhook.urllib.request.urlopen", side_effect=fake_urlopen),
        django_capture_on_commit_callbacks(execute=True),
    ):
        resp = client.post(
            "/api/transactions/",
            {
                "date": "2026-12-28",
                "transaction_type": "Income",
                "to_account": usd_acct.id,
                "category": "Salary",
                "description": "Freelance milestone",
                "amount": "250.50",
                "currency": "USD",
                "goal": goal.id,
                "fx_rate": "4012.500000",
            },
            format="json",
        )

    assert resp.status_code == 201
    assert called.wait(timeout=2.0), "Webhook thread did not fire within timeout"

    created_id = str(resp.json()["id"])
    assert captured["url"] == "https://script.google.com/macros/s/test/exec"
    assert captured["method"] == "POST"
    assert captured["content_type"] == "application/json; charset=utf-8"
    assert captured["timeout"] == WEBHOOK_TIMEOUT_SECONDS
    assert captured["is_daemon"] is True
    assert captured["body"] == {
        "secret": "test-webhook-secret",
        "action": "create",
        "rows": [
            {
                "app_id": created_id,
                "date": "2026-12-28",
                "transaction_type": "Income",
                "from_account": "",
                "to_account": "Arq USD",
                "category": "Salary",
                "description": "Freelance milestone",
                "amount": "250.50",
                "currency": "USD",
                "goal": "Japan Trip",
                "fx_rate": "4012.500000",
                "transfer_id": "",
            }
        ],
    }


@pytest.mark.django_db
def test_sheets_webhook_sends_both_legs_for_fx_transfer(
    settings,
    django_capture_on_commit_callbacks,
):
    settings.SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/test/exec"
    settings.SHEETS_WEBHOOK_SECRET = "test-webhook-secret"
    fixtures = _setup_api_fixtures()
    client: APIClient = fixtures["client"]  # type: ignore[assignment]
    cop_acct: Account = fixtures["cop_acct"]  # type: ignore[assignment]
    usd_acct: Account = fixtures["usd_acct"]  # type: ignore[assignment]
    goal: Goal = fixtures["goal"]  # type: ignore[assignment]

    called = threading.Event()
    captured: dict[str, object] = {}

    def fake_urlopen(req, timeout=None):
        captured["timeout"] = timeout
        captured["body"] = json.loads(req.data.decode("utf-8"))
        called.set()
        return _make_mock_response(200)

    with (
        patch(
            "finance.services.sheets_webhook.urllib.request.urlopen",
            side_effect=fake_urlopen,
        ) as mock_urlopen,
        django_capture_on_commit_callbacks(execute=True),
    ):
        resp = client.post(
            "/api/transactions/fx-transfer/",
            {
                "date": "2026-12-29",
                "from_account": cop_acct.id,
                "to_account": usd_acct.id,
                "from_amount": "400000.00",
                "to_amount": "100.00",
                "fx_rate": "4000.000000",
                "description": "Buy USD for trip",
                "goal": goal.id,
                "transfer_id": "FX-010",
            },
            format="json",
        )

    assert resp.status_code == 201
    assert called.wait(timeout=2.0), "Webhook thread did not fire within timeout"
    assert mock_urlopen.call_count == 1
    assert captured["timeout"] == 5
    outgoing_id = str(resp.json()["outgoing"]["id"])
    incoming_id = str(resp.json()["incoming"]["id"])
    assert captured["body"] == {
        "secret": "test-webhook-secret",
        "action": "create",
        "rows": [
            {
                "app_id": outgoing_id,
                "date": "2026-12-29",
                "transaction_type": "Transfer",
                "from_account": "Nu Main",
                "to_account": "",
                "category": "Transfer",
                "description": "Buy USD for trip",
                "amount": "400000.00",
                "currency": "COP",
                "goal": "",
                "fx_rate": "4000.000000",
                "transfer_id": "FX-010",
            },
            {
                "app_id": incoming_id,
                "date": "2026-12-29",
                "transaction_type": "Transfer",
                "from_account": "",
                "to_account": "Arq USD",
                "category": "Transfer",
                "description": "Buy USD for trip",
                "amount": "100.00",
                "currency": "USD",
                "goal": "Japan Trip",
                "fx_rate": "4000.000000",
                "transfer_id": "FX-010",
            },
        ],
    }


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("exc", "expected_log_fragment"),
    [
        (urllib.error.URLError("connection refused"), "URLError"),
        (
            urllib.error.HTTPError(
                "https://script.google.com/macros/s/test/exec",
                502,
                "Bad Gateway",
                hdrs=None,  # type: ignore[arg-type]
                fp=None,
            ),
            "HTTP 502",
        ),
        (TimeoutError("timed out"), "TimeoutError"),
    ],
)
def test_sheets_webhook_network_failure_never_fails_api_and_logs_sanitized_warning(
    settings,
    django_capture_on_commit_callbacks,
    caplog,
    exc: Exception,
    expected_log_fragment: str,
):
    settings.SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/test/exec"
    settings.SHEETS_WEBHOOK_SECRET = "ultra-secret-value-999"
    fixtures = _setup_api_fixtures()
    client: APIClient = fixtures["client"]  # type: ignore[assignment]
    cop_acct: Account = fixtures["cop_acct"]  # type: ignore[assignment]

    attempted = threading.Event()
    finished = threading.Event()

    def failing_urlopen(req, timeout=None):
        attempted.set()
        try:
            raise exc
        finally:
            finished.set()

    with (
        caplog.at_level(logging.WARNING, logger="finance.services.sheets_webhook"),
        patch(
            "finance.services.sheets_webhook.urllib.request.urlopen",
            side_effect=failing_urlopen,
        ),
        django_capture_on_commit_callbacks(execute=True),
    ):
        resp = client.post(
            "/api/transactions/",
            {
                "date": "2026-12-28",
                "transaction_type": "Expense",
                "from_account": cop_acct.id,
                "category": "Medical",
                "description": "Private Sensitive Note",
                "amount": "987654.32",
                "currency": "COP",
            },
            format="json",
        )

    assert resp.status_code == 201
    assert attempted.wait(timeout=2.0), "Webhook thread did not attempt request"
    assert finished.wait(timeout=2.0)

    # Wait briefly for the logger call right after urlopen raises in the worker thread
    for _ in range(50):
        if caplog.records:
            break
        threading.Event().wait(0.01)

    assert len(caplog.records) == 1
    log_msg = caplog.records[0].getMessage()
    assert "1 row(s)" in log_msg
    assert expected_log_fragment in log_msg
    # Ensure sensitive details are never logged
    assert "ultra-secret-value-999" not in log_msg
    assert "Private Sensitive Note" not in log_msg
    assert "987654.32" not in log_msg
    assert "Nu Main" not in log_msg
    assert "script.google.com" not in log_msg


@pytest.mark.django_db
def test_sheets_webhook_fires_update_on_patch_and_delete_on_single_delete(
    settings,
    django_capture_on_commit_callbacks,
):
    settings.SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/test/exec"
    settings.SHEETS_WEBHOOK_SECRET = "test-webhook-secret"
    fixtures = _setup_api_fixtures()
    client: APIClient = fixtures["client"]  # type: ignore[assignment]
    cop_acct: Account = fixtures["cop_acct"]  # type: ignore[assignment]

    captured_bodies: list[dict[str, object]] = []
    event = threading.Event()

    def fake_urlopen(req, timeout=None):
        captured_bodies.append(json.loads(req.data.decode("utf-8")))
        event.set()
        return _make_mock_response(200)

    with patch(
        "finance.services.sheets_webhook.urllib.request.urlopen",
        side_effect=fake_urlopen,
    ) as mock_urlopen:
        # 1. Create
        event.clear()
        with django_capture_on_commit_callbacks(execute=True):
            create_resp = client.post(
                "/api/transactions/",
                {
                    "date": "2026-12-28",
                    "transaction_type": "Expense",
                    "from_account": cop_acct.id,
                    "category": "Food",
                    "description": "Dinner",
                    "amount": "45000.00",
                    "currency": "COP",
                },
                format="json",
            )
        assert create_resp.status_code == 201
        assert event.wait(timeout=2.0)
        txn_id = create_resp.json()["id"]

        # 2. Patch -> action: "update" with match snapshot
        event.clear()
        with django_capture_on_commit_callbacks(execute=True):
            patch_resp = client.patch(
                f"/api/transactions/{txn_id}/",
                {"description": "Updated dinner", "amount": "52000.00"},
                format="json",
            )
        assert patch_resp.status_code == 200
        assert event.wait(timeout=2.0)

        # 3. Delete -> action: "delete" with pre-delete snapshot
        event.clear()
        with django_capture_on_commit_callbacks(execute=True):
            delete_resp = client.delete(f"/api/transactions/{txn_id}/")
        assert delete_resp.status_code == 204
        assert event.wait(timeout=2.0)

    assert mock_urlopen.call_count == 3
    assert captured_bodies[0]["action"] == "create"
    assert captured_bodies[1] == {
        "secret": "test-webhook-secret",
        "action": "update",
        "rows": [
            {
                "app_id": str(txn_id),
                "date": "2026-12-28",
                "transaction_type": "Expense",
                "from_account": "Nu Main",
                "to_account": "",
                "category": "Food",
                "description": "Updated dinner",
                "amount": "52000.00",
                "currency": "COP",
                "goal": "",
                "fx_rate": "",
                "transfer_id": "",
                "match": {
                    "app_id": str(txn_id),
                    "date": "2026-12-28",
                    "transaction_type": "Expense",
                    "from_account": "Nu Main",
                    "to_account": "",
                    "category": "Food",
                    "description": "Dinner",
                    "amount": "45000.00",
                    "currency": "COP",
                    "goal": "",
                    "fx_rate": "",
                    "transfer_id": "",
                },
            }
        ],
    }
    assert captured_bodies[2] == {
        "secret": "test-webhook-secret",
        "action": "delete",
        "rows": [
            {
                "app_id": str(txn_id),
                "date": "2026-12-28",
                "transaction_type": "Expense",
                "from_account": "Nu Main",
                "to_account": "",
                "category": "Food",
                "description": "Updated dinner",
                "amount": "52000.00",
                "currency": "COP",
                "goal": "",
                "fx_rate": "",
                "transfer_id": "",
            }
        ],
    }


@pytest.mark.django_db
def test_sheets_webhook_fires_delete_for_both_legs_of_linked_fx_transfer(
    settings,
    django_capture_on_commit_callbacks,
):
    settings.SHEETS_WEBHOOK_URL = "https://script.google.com/macros/s/test/exec"
    settings.SHEETS_WEBHOOK_SECRET = "test-webhook-secret"
    fixtures = _setup_api_fixtures()
    client: APIClient = fixtures["client"]  # type: ignore[assignment]
    cop_acct: Account = fixtures["cop_acct"]  # type: ignore[assignment]
    usd_acct: Account = fixtures["usd_acct"]  # type: ignore[assignment]
    goal: Goal = fixtures["goal"]  # type: ignore[assignment]

    captured_bodies: list[dict[str, object]] = []
    event = threading.Event()

    def fake_urlopen(req, timeout=None):
        captured_bodies.append(json.loads(req.data.decode("utf-8")))
        event.set()
        return _make_mock_response(200)

    with patch(
        "finance.services.sheets_webhook.urllib.request.urlopen",
        side_effect=fake_urlopen,
    ):
        event.clear()
        with django_capture_on_commit_callbacks(execute=True):
            create_resp = client.post(
                "/api/transactions/fx-transfer/",
                {
                    "date": "2026-12-29",
                    "from_account": cop_acct.id,
                    "to_account": usd_acct.id,
                    "from_amount": "400000.00",
                    "to_amount": "100.00",
                    "fx_rate": "4000.000000",
                    "description": "Buy USD for trip",
                    "goal": goal.id,
                    "transfer_id": "FX-020",
                },
                format="json",
            )
        assert create_resp.status_code == 201
        assert event.wait(timeout=2.0)

        outgoing_id = create_resp.json()["outgoing"]["id"]
        incoming_id = create_resp.json()["incoming"]["id"]

        event.clear()
        with django_capture_on_commit_callbacks(execute=True):
            delete_resp = client.delete(f"/api/transactions/{outgoing_id}/?delete_linked=true")
        assert delete_resp.status_code == 204
        assert event.wait(timeout=2.0)

    assert len(captured_bodies) == 2
    assert captured_bodies[1] == {
        "secret": "test-webhook-secret",
        "action": "delete",
        "rows": [
            {
                "app_id": str(outgoing_id),
                "date": "2026-12-29",
                "transaction_type": "Transfer",
                "from_account": "Nu Main",
                "to_account": "",
                "category": "Transfer",
                "description": "Buy USD for trip",
                "amount": "400000.00",
                "currency": "COP",
                "goal": "",
                "fx_rate": "4000.000000",
                "transfer_id": "FX-020",
            },
            {
                "app_id": str(incoming_id),
                "date": "2026-12-29",
                "transaction_type": "Transfer",
                "from_account": "",
                "to_account": "Arq USD",
                "category": "Transfer",
                "description": "Buy USD for trip",
                "amount": "100.00",
                "currency": "USD",
                "goal": "Japan Trip",
                "fx_rate": "4000.000000",
                "transfer_id": "FX-020",
            },
        ],
    }
