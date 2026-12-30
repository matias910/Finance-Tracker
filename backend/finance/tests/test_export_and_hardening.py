from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import date
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from finance.models import (
    Account,
    AccountType,
    Currency,
    FxRate,
    FxRateSource,
    Goal,
    Transaction,
    TransactionType,
)


@pytest.mark.django_db
def test_healthz_endpoint_is_unauthenticated_and_non_cacheable():
    client = APIClient()
    response = client.get("/healthz/")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response["Cache-Control"] == "no-store"


@pytest.mark.django_db
def test_export_requires_authentication():
    client = APIClient()
    assert client.get("/api/export/?format=json").status_code == 403
    assert client.get("/api/export/?format=csv").status_code == 403


@pytest.mark.django_db
def test_export_json_and_csv_zip_preserve_exact_decimals_and_no_store():
    user_model = get_user_model()
    user = user_model.objects.create_user(username="owner", password="StrongPassword!123")

    nu = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("1250000.50"),
        is_available=True,
    )
    arq = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.BANK,
        currency=Currency.USD,
        opening_balance=Decimal("420.75"),
        is_available=False,
    )
    goal = Goal.objects.create(
        name="Emergency Fund",
        target_amount=Decimal("5000000.00"),
        currency=Currency.COP,
        deadline=date(2027, 6, 30),
    )
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3512.123456"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
        is_active=True,
    )
    Transaction.objects.create(
        date=date(2026, 12, 15),
        transaction_type=TransactionType.EXPENSE,
        from_account=arq,
        category="Software",
        description="Hosting",
        amount=Decimal("19.99"),
        currency=Currency.USD,
        goal=goal,
        fx_rate=Decimal("3500.500000"),
    )

    client = APIClient()
    client.force_authenticate(user=user)

    # JSON export
    json_resp = client.get("/api/export/?format=json")
    assert json_resp.status_code == 200
    assert json_resp["Cache-Control"] == "no-store"
    assert "attachment;" in json_resp["Content-Disposition"]
    assert ".json" in json_resp["Content-Disposition"]

    payload = json.loads(json_resp.content.decode("utf-8"))
    assert payload["schema_version"] == 1
    assert payload["counts"] == {
        "accounts": 2,
        "goals": 1,
        "transactions": 1,
        "fx_rates": 1,
        "scheduled_transactions": 0,
        "category_caps": 0,
    }
    assert payload["accounts"][0]["name"] == nu.name
    assert payload["accounts"][0]["opening_balance"] == "1250000.50"
    assert payload["accounts"][1]["opening_balance"] == "420.75"
    assert payload["transactions"][0]["amount"] == "19.99"
    assert payload["transactions"][0]["fx_rate"] == "3500.500000"
    assert payload["fx_rates"][0]["rate"] == "3512.123456"

    # CSV ZIP bundle export
    csv_resp = client.get("/api/export/?format=csv")
    assert csv_resp.status_code == 200
    assert csv_resp["Cache-Control"] == "no-store"
    assert csv_resp["Content-Type"] == "application/zip"
    assert ".zip" in csv_resp["Content-Disposition"]

    with zipfile.ZipFile(io.BytesIO(csv_resp.content), "r") as zf:
        names = set(zf.namelist())
        assert names == {
            "accounts.csv",
            "goals.csv",
            "transactions.csv",
            "fx_rates.csv",
            "scheduled_transactions.csv",
            "category_caps.csv",
            "metadata.json",
        }
        txn_rows = list(csv.DictReader(io.StringIO(zf.read("transactions.csv").decode("utf-8"))))
        assert len(txn_rows) == 1
        assert txn_rows[0]["amount"] == "19.99"
        assert txn_rows[0]["fx_rate"] == "3500.500000"
        assert txn_rows[0]["from_account"] == "Arq USD"
        assert txn_rows[0]["goal"] == "Emergency Fund"

    # Unsupported format rejected
    bad_resp = client.get("/api/export/?format=xml")
    assert bad_resp.status_code == 400


@pytest.mark.django_db
def test_spa_catchall_sets_no_cache_header(tmp_path):
    from django.test import RequestFactory

    from config.urls import spa_index_view

    (tmp_path / "index.html").write_text("<!doctype html><html><body>SPA</body></html>")
    request = RequestFactory().get("/transactions")

    with override_settings(FRONTEND_DIST_DIR=tmp_path):
        response = spa_index_view(request)

    assert response.status_code == 200
    assert response["Cache-Control"] == "no-cache"
    assert b"SPA" in response.content


@pytest.mark.django_db
def test_database_cache_enforces_login_rate_limiting():
    call_command("createcachetable")
    user_model = get_user_model()
    user_model.objects.create_user(username="owner", password="StrongPassword!123")

    db_cache = {
        "default": {
            "BACKEND": "django.core.cache.backends.db.DatabaseCache",
            "LOCATION": "django_cache_table",
        }
    }

    with override_settings(CACHES=db_cache):
        from django.core.cache import cache

        cache.clear()
        client = APIClient()
        for _ in range(5):
            resp = client.post(
                "/api/auth/login/",
                {"username": "owner", "password": "wrong"},
                format="json",
            )
            assert resp.status_code == 401

        throttled = client.post(
            "/api/auth/login/",
            {"username": "owner", "password": "wrong"},
            format="json",
        )
        assert throttled.status_code == 429


@pytest.mark.django_db
def test_verify_integrity_management_command_succeeds():
    Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("100000.00"),
        is_available=True,
    )
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3500.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
        is_active=True,
    )
    out = io.StringIO()
    call_command("verify_integrity", stdout=out)
    summary = json.loads(out.getvalue())
    assert summary["health_status"] == "OK"
    assert summary["accounts"] == 1
