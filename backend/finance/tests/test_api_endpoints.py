from __future__ import annotations

from datetime import date
from decimal import Decimal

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
    Transaction,
    TransactionType,
)

User = get_user_model()


@pytest.fixture
def auth_client(db) -> APIClient:
    user = User.objects.create_user(username="owner", password="StrongPassword!2026")
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def seeded_fx(db) -> FxRate:
    return FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3500.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
    )


@pytest.mark.django_db
def test_accounts_crud_and_protected_delete(auth_client, seeded_fx) -> None:
    create_resp = auth_client.post(
        "/api/accounts/",
        {
            "name": "Nu Main",
            "account_type": AccountType.BANK,
            "currency": Currency.COP,
            "opening_balance": "1500000.00",
            "is_available": True,
            "include_in_net_worth": True,
        },
        format="json",
    )
    assert create_resp.status_code == 201
    acc = create_resp.json()
    assert acc["opening_balance"] == "1500000.00"
    assert acc["current_balance"] == "1500000.00"
    assert isinstance(acc["current_balance"], str)

    # Create an expense on this account
    txn_resp = auth_client.post(
        "/api/transactions/",
        {
            "date": "2026-12-10",
            "transaction_type": TransactionType.EXPENSE,
            "from_account": acc["id"],
            "category": "Food",
            "description": "Groceries",
            "amount": "200000.00",
            "currency": Currency.COP,
        },
        format="json",
    )
    assert txn_resp.status_code == 201

    detail_resp = auth_client.get(f"/api/accounts/{acc['id']}/")
    assert detail_resp.status_code == 200
    assert detail_resp.json()["current_balance"] == "1300000.00"

    # Deleting referenced account must fail with 409 Conflict
    del_resp = auth_client.delete(f"/api/accounts/{acc['id']}/")
    assert del_resp.status_code == 409


@pytest.mark.django_db
def test_transactions_usd_auto_lock_fx_validation_and_filtering(auth_client, seeded_fx) -> None:
    usd_acc = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
        opening_balance=Decimal("100.00"),
    )
    cop_acc = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("500000.00"),
    )

    # New USD transaction without fx_rate auto-locks reference rate (3500.000000)
    resp = auth_client.post(
        "/api/transactions/",
        {
            "date": "2026-12-15",
            "transaction_type": TransactionType.INCOME,
            "to_account": usd_acc.id,
            "category": "Salary",
            "description": "Remote invoice",
            "amount": "250.50",
            "currency": Currency.USD,
        },
        format="json",
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["fx_rate"] == "3500.000000"
    assert body["fx_rate_is_locked"] is True
    assert Decimal(body["cop_equivalent"]) == Decimal("876750.00")

    # Domain validation: currency mismatch rejected
    bad_currency = auth_client.post(
        "/api/transactions/",
        {
            "date": "2026-12-16",
            "transaction_type": TransactionType.EXPENSE,
            "from_account": cop_acc.id,
            "category": "Food",
            "amount": "10.00",
            "currency": Currency.USD,
        },
        format="json",
    )
    assert bad_currency.status_code == 400

    # Domain validation: self-transfer rejected
    self_transfer = auth_client.post(
        "/api/transactions/",
        {
            "date": "2026-12-16",
            "transaction_type": TransactionType.TRANSFER,
            "from_account": cop_acc.id,
            "to_account": cop_acc.id,
            "amount": "10000.00",
            "currency": Currency.COP,
        },
        format="json",
    )
    assert self_transfer.status_code == 400

    # Historical blank-FX USD row can be filtered via missing_fx=true and patched to lock rate
    blank_fx = Transaction.objects.create(
        date=date(2026, 11, 1),
        transaction_type=TransactionType.INCOME,
        to_account=usd_acc,
        category="Freelance",
        description="Old USD row",
        amount=Decimal("50.00"),
        currency=Currency.USD,
        fx_rate=None,
    )
    missing_resp = auth_client.get("/api/transactions/?missing_fx=true")
    assert missing_resp.status_code == 200
    assert missing_resp.json()["count"] == 1
    assert missing_resp.json()["results"][0]["id"] == blank_fx.id

    patch_resp = auth_client.patch(
        f"/api/transactions/{blank_fx.id}/",
        {"fx_rate": "3420.00"},
        format="json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["fx_rate"] == "3420.000000"
    assert patch_resp.json()["fx_rate_is_locked"] is True


@pytest.mark.django_db
def test_atomic_fx_transfer_pair_and_health_ok(auth_client, seeded_fx) -> None:
    cop_acc = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("2000000.00"),
        is_available=True,
    )
    usd_acc = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
        opening_balance=Decimal("0.00"),
    )
    goal = Goal.objects.create(
        name="Laptop",
        target_amount=Decimal("500.00"),
        currency=Currency.USD,
        deadline=date(2027, 6, 30),
    )

    # Coherent COP -> USD conversion
    resp = auth_client.post(
        "/api/transactions/fx-transfer/",
        {
            "date": "2026-12-20",
            "from_account": cop_acc.id,
            "to_account": usd_acc.id,
            "from_amount": "700000.00",
            "to_amount": "200.00",
            "fx_rate": "3500.00",
            "description": "Convert COP to USD",
            "goal": goal.id,
        },
        format="json",
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["transfer_id"] == "FX-001"
    assert data["outgoing"]["goal"] is None
    assert data["incoming"]["goal"] == goal.id

    # Health must remain OK (Check #1 and Check #9 pass)
    health_resp = auth_client.get("/api/health/")
    assert health_resp.status_code == 200
    assert health_resp.json()["status"] == "OK"

    # Incoherent FX transfer is rejected atomically (0 new rows created)
    count_before = Transaction.objects.count()
    bad_resp = auth_client.post(
        "/api/transactions/fx-transfer/",
        {
            "date": "2026-12-21",
            "from_account": cop_acc.id,
            "to_account": usd_acc.id,
            "from_amount": "700000.00",
            "to_amount": "250.00",
            "fx_rate": "3500.00",
        },
        format="json",
    )
    assert bad_resp.status_code == 400
    assert Transaction.objects.count() == count_before

    # Deleting with delete_linked=true deletes both legs atomically
    del_resp = auth_client.delete(f"/api/transactions/{data['outgoing']['id']}/?delete_linked=true")
    assert del_resp.status_code == 204
    assert Transaction.objects.filter(transfer_id="FX-001").count() == 0


@pytest.mark.django_db
def test_goals_dashboard_3x3_and_settings_endpoints(auth_client, seeded_fx) -> None:
    cop_acc = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("8000000.00"),
        is_available=True,
        include_in_net_worth=True,
    )
    usd_acc = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
        opening_balance=Decimal("1000.00"),
        is_available=False,
        include_in_net_worth=True,
    )

    goal_resp = auth_client.post(
        "/api/goals/",
        {
            "name": "Emergency Fund",
            "target_amount": "2000000.00",
            "currency": Currency.COP,
            "deadline": "2027-03-31",
        },
        format="json",
    )
    assert goal_resp.status_code == 201
    assert goal_resp.json()["remaining"] == "2000000.00"

    # Log Dec 2026 income & expense
    auth_client.post(
        "/api/transactions/",
        {
            "date": "2026-12-05",
            "transaction_type": TransactionType.INCOME,
            "to_account": cop_acc.id,
            "category": "Salary",
            "amount": "3000000.00",
            "currency": Currency.COP,
        },
        format="json",
    )
    auth_client.post(
        "/api/transactions/",
        {
            "date": "2026-12-10",
            "transaction_type": TransactionType.EXPENSE,
            "from_account": cop_acc.id,
            "category": "Food",
            "amount": "500000.00",
            "currency": Currency.COP,
        },
        format="json",
    )

    # Dashboard 3x3 payload for Dec 2026
    dash_resp = auth_client.get("/api/dashboard/?period=this_month&as_of_date=2026-12-29")
    assert dash_resp.status_code == 200
    dash = dash_resp.json()

    assert dash["period"] == {
        "preset": "this_month",
        "start_date": "2026-12-01",
        "end_date": "2026-12-31",
    }
    assert dash["fx"]["rate"] == "3500.000000"
    assert dash["health"]["status"] == "OK"

    # COP: 8M + 3M - 0.5M = 10.5M; USD: 1000 * 3500 = 3.5M -> Net Worth = 14.0M
    pos = dash["current_position"]
    assert Decimal(pos["cop_total"]) == Decimal("10500000.00")
    assert Decimal(pos["usd_total"]) == Decimal("1000.00")
    assert Decimal(pos["net_worth_cop"]) == Decimal("14000000.00")
    assert pos["floor_status"] == "SAFE"
    assert isinstance(pos["net_worth_cop"], str)

    assert Decimal(dash["period_cash_flow"]["income_cop"]) == Decimal("3000000.00")
    assert Decimal(dash["period_cash_flow"]["expenses_cop"]) == Decimal("500000.00")
    assert Decimal(dash["period_cash_flow"]["period_savings_cop"]) == Decimal("2500000.00")
    assert Decimal(dash["period_cash_flow"]["saved_share_pct"]) == Decimal("83.33")
    assert Decimal(dash["period_cash_flow"]["spent_share_pct"]) == Decimal("16.67")
    assert dash["overview_granularity"] == "monthly"
    assert len(dash["active_goals"]) == 1
    assert len(dash["net_worth_evolution"]) == 1
    assert len(dash["monthly_overview"]) == 1

    # Overview granularities: weekly, quarterly, yearly + invalid 400
    for gran in ("weekly", "quarterly", "yearly"):
        g_resp = auth_client.get(f"/api/dashboard/?period=all_time&overview_granularity={gran}")
        assert g_resp.status_code == 200
        g_body = g_resp.json()
        assert g_body["overview_granularity"] == gran
        assert len(g_body["monthly_overview"]) >= 1
        assert sum(Decimal(r["income_cop"]) for r in g_body["monthly_overview"]) == Decimal(
            "3000000.00"
        )
        assert sum(Decimal(r["expenses_cop"]) for r in g_body["monthly_overview"]) == Decimal(
            "500000.00"
        )

    bad_gran = auth_client.get("/api/dashboard/?overview_granularity=decade")
    assert bad_gran.status_code == 400

    # Invalid custom range returns 400
    bad_dash = auth_client.get(
        "/api/dashboard/?period=custom&start_date=2026-12-31&end_date=2026-12-01"
    )
    assert bad_dash.status_code == 400

    # Update Net Worth Floor above 14M -> floor_status flips to WARNING
    settings_resp = auth_client.patch(
        "/api/settings/",
        {"net_worth_floor_cop": "15000000.00"},
        format="json",
    )
    assert settings_resp.status_code == 200
    assert settings_resp.json()["net_worth_floor_cop"] == "15000000.00"

    dash2 = auth_client.get("/api/dashboard/?period=all_time").json()
    assert dash2["current_position"]["floor_status"] == "WARNING"
    assert Decimal(dash2["current_position"]["buffer_cop"]) == Decimal("-1000000.00")
    assert usd_acc.id > 0
