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
    FinanceSettings,
    FxRate,
    FxRateSource,
    Goal,
    Transaction,
    TransactionType,
)
from finance.services.fx import clear_manual_fx_override, set_manual_fx_override


@pytest.mark.django_db
def test_sync_version_requires_auth_and_sets_no_store():
    client = APIClient()
    assert client.get("/api/sync-version/").status_code == 403

    user_model = get_user_model()
    user = user_model.objects.create_user(username="owner", password="StrongPassword!123")
    client.force_authenticate(user=user)

    resp = client.get("/api/sync-version/")
    assert resp.status_code == 200
    assert resp["Cache-Control"] == "no-store"
    assert isinstance(resp.json()["version"], int)
    assert resp.json()["version"] >= 1


@pytest.mark.django_db
def test_sync_version_increments_on_all_domain_mutations_and_deletions():
    user_model = get_user_model()
    user = user_model.objects.create_user(username="owner", password="StrongPassword!123")
    client = APIClient()
    client.force_authenticate(user=user)

    def current_version() -> int:
        resp = client.get("/api/sync-version/")
        assert resp.status_code == 200
        return resp.json()["version"]

    v0 = current_version()

    # Account create & update
    acct = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("100000.00"),
        is_available=True,
    )
    v1 = current_version()
    assert v1 > v0

    acct.opening_balance = Decimal("150000.00")
    acct.save()
    v2 = current_version()
    assert v2 > v1

    # Goal create & delete
    goal = Goal.objects.create(
        name="Travel",
        target_amount=Decimal("2000000.00"),
        currency=Currency.COP,
        deadline=date(2027, 12, 31),
    )
    v3 = current_version()
    assert v3 > v2

    # Transaction create & delete
    txn = Transaction.objects.create(
        date=date(2026, 12, 20),
        transaction_type=TransactionType.EXPENSE,
        from_account=acct,
        category="Food",
        description="Lunch",
        amount=Decimal("25000.00"),
        currency=Currency.COP,
        goal=goal,
    )
    v4 = current_version()
    assert v4 > v3

    txn.delete()
    v5 = current_version()
    assert v5 > v4

    goal.delete()
    v6 = current_version()
    assert v6 > v5

    # FX create, manual override, and clear override (.update() path)
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3500.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
        is_active=True,
    )
    v7 = current_version()
    assert v7 > v6

    set_manual_fx_override(Decimal("3600.000000"))
    v8 = current_version()
    assert v8 > v7

    clear_manual_fx_override(allow_refresh=False)
    v9 = current_version()
    assert v9 > v8

    # FinanceSettings update (without infinite signal recursion)
    settings_obj = FinanceSettings.get_solo()
    settings_obj.net_worth_floor_cop = Decimal("12000000.00")
    settings_obj.save()
    v10 = current_version()
    assert v10 > v9

    # Account delete
    acct.delete()
    v11 = current_version()
    assert v11 > v10
