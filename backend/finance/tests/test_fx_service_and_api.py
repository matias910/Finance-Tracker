from __future__ import annotations

import json
import urllib.error
from datetime import date, timedelta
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
    TransactionType,
)
from finance.services.fx import create_transaction

User = get_user_model()


def _mock_http_response(payload: object, status: int = 200) -> MagicMock:
    raw = json.dumps(payload).encode("utf-8")
    cm = MagicMock()
    cm.__enter__.return_value.status = status
    cm.__enter__.return_value.read.return_value = raw
    return cm


@pytest.fixture
def auth_client(db) -> APIClient:
    user = User.objects.create_user(username="owner", password="StrongPassword!2026")
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.mark.django_db
def test_fx_primary_provider_fetches_exact_decimal_and_caches_for_4h(auth_client) -> None:
    calls: list[tuple[str, int]] = []

    def fake_urlopen(req, timeout=None):
        calls.append((req.full_url, timeout))
        return _mock_http_response({"result": "success", "rates": {"COP": 3912.456789}})

    with patch("finance.services.fx.urllib.request.urlopen", side_effect=fake_urlopen):
        resp1 = auth_client.get("/api/fx/current/")
        assert resp1.status_code == 200
        body1 = resp1.json()
        assert body1["rate"] == "3912.456789"
        assert body1["source"] == FxRateSource.OPEN_ER_API
        assert body1["is_stale"] is False
        assert body1["is_manual_override"] is False
        assert len(calls) == 1
        assert calls[0][1] == 5  # Enforced 5s HTTP timeout

        # Second call within 4h TTL must hit PostgreSQL cache (no second HTTP call)
        resp2 = auth_client.get("/api/fx/current/")
        assert resp2.status_code == 200
        assert resp2.json()["rate"] == "3912.456789"
        assert len(calls) == 1


@pytest.mark.django_db
def test_fx_expired_cache_refreshes_and_falls_back_to_trm(auth_client) -> None:
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3800.000000"),
        observed_at=timezone.now() - timedelta(hours=5),
        source=FxRateSource.OPEN_ER_API,
    )

    def fake_urlopen(req, timeout=None):
        if "open.er-api.com" in req.full_url:
            raise urllib.error.URLError("Primary down")
        if "datos.gov.co" in req.full_url:
            return _mock_http_response([{"valor": "3888.50"}])
        raise AssertionError(f"Unexpected URL: {req.full_url}")

    with patch("finance.services.fx.urllib.request.urlopen", side_effect=fake_urlopen):
        resp = auth_client.get("/api/fx/current/")
        assert resp.status_code == 200
        body = resp.json()
        assert body["rate"] == "3888.500000"
        assert body["source"] == FxRateSource.DATOS_GOV_TRM
        assert body["is_stale"] is False


@pytest.mark.django_db
def test_fx_outage_returns_last_cached_rate_marked_stale(auth_client) -> None:
    old_ts = timezone.now() - timedelta(hours=8)
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3750.120000"),
        observed_at=old_ts,
        source=FxRateSource.OPEN_ER_API,
    )

    with patch(
        "finance.services.fx.urllib.request.urlopen",
        side_effect=TimeoutError("timed out"),
    ):
        resp = auth_client.get("/api/fx/current/")
        assert resp.status_code == 200
        body = resp.json()
        assert body["rate"] == "3750.120000"
        assert body["is_stale"] is True
        assert body["last_error"] is not None


@pytest.mark.django_db
def test_fx_manual_refresh_override_clear_and_locked_txn_immutability(auth_client) -> None:
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3500.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
    )
    usd_acc = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
    )
    locked_txn = create_transaction(
        txn_date=date(2026, 12, 15),
        transaction_type=TransactionType.INCOME,
        to_account=usd_acc,
        category="Salary",
        amount=Decimal("100.00"),
        currency=Currency.USD,
    )
    assert locked_txn.fx_rate == Decimal("3500.000000")

    # 1. Manual refresh bypasses 4h TTL
    with patch(
        "finance.services.fx.urllib.request.urlopen",
        return_value=_mock_http_response({"result": "success", "rates": {"COP": 3600.25}}),
    ):
        refresh_resp = auth_client.post("/api/fx/refresh/")
        assert refresh_resp.status_code == 200
        assert refresh_resp.json()["rate"] == "3600.250000"

    # 2. Manual override takes precedence
    put_resp = auth_client.put("/api/fx/override/", {"rate": "4000.00"}, format="json")
    assert put_resp.status_code == 200
    assert put_resp.json()["rate"] == "4000.000000"
    assert put_resp.json()["is_manual_override"] is True

    cur_resp = auth_client.get("/api/fx/current/")
    assert cur_resp.status_code == 200
    assert cur_resp.json()["rate"] == "4000.000000"
    assert cur_resp.json()["is_manual_override"] is True

    # 3. Clearing manual override reverts cleanly to the market rate (3600.25)
    del_resp = auth_client.delete("/api/fx/override/")
    assert del_resp.status_code == 200
    assert del_resp.json()["rate"] == "3600.250000"
    assert del_resp.json()["is_manual_override"] is False

    # 4. Locked historical transaction FX rate was NEVER mutated
    locked_txn.refresh_from_db()
    assert locked_txn.fx_rate == Decimal("3500.000000")
