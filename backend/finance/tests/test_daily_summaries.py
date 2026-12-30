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
    Transaction,
    TransactionType,
)


def _auth_client() -> APIClient:
    user_model = get_user_model()
    user, _ = user_model.objects.get_or_create(username="owner_m73")
    user.set_password("StrongPassword!123")
    user.save()
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _seed_accounts_and_fx() -> tuple[Account, Account, Account]:
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("4000.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.MANUAL,
        is_manual_override=True,
        is_active=True,
    )
    nu = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("1000000.00"),
        is_available=True,
    )
    savings = Account.objects.create(
        name="Nu Savings",
        account_type=AccountType.SAVINGS,
        currency=Currency.COP,
        opening_balance=Decimal("500000.00"),
        is_available=False,
    )
    arq = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.BANK,
        currency=Currency.USD,
        opening_balance=Decimal("200.00"),
        is_available=False,
    )
    return nu, savings, arq


@pytest.mark.django_db
def test_daily_summaries_cop_usd_mixed_transfer_only_and_zero_cancellation():
    nu, savings, arq = _seed_accounts_and_fx()
    client = _auth_client()

    # Day 1 (2026-12-28): Mixed COP (+100k - 20k = +80k) & USD (-9.99) + excluded Transfer
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.INCOME,
        to_account=nu,
        category="Freelance",
        amount=Decimal("100000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Food",
        amount=Decimal("20000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.EXPENSE,
        from_account=arq,
        category="Software",
        amount=Decimal("9.99"),
        currency=Currency.USD,
        fx_rate=Decimal("4000.000000"),
    )
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.TRANSFER,
        from_account=nu,
        to_account=savings,
        amount=Decimal("500000.00"),
        currency=Currency.COP,
    )

    # Day 2 (2026-12-27): Transfer-only day -> cop_net None, usd_net None
    Transaction.objects.create(
        date=date(2026, 12, 27),
        transaction_type=TransactionType.TRANSFER,
        from_account=nu,
        to_account=savings,
        amount=Decimal("250000.00"),
        currency=Currency.COP,
    )

    # Day 3 (2026-12-26): Exact 0.00 COP cancellation (+50k - 50k = 0.00), no USD -> usd_net None
    Transaction.objects.create(
        date=date(2026, 12, 26),
        transaction_type=TransactionType.INCOME,
        to_account=nu,
        category="Refund",
        amount=Decimal("50000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 26),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Food",
        amount=Decimal("50000.00"),
        currency=Currency.COP,
    )

    resp = client.get("/api/transactions/")
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["count"] == 7
    summaries = payload["daily_summaries"]

    assert summaries["2026-12-28"] == {"cop_net": "80000.00", "usd_net": "-9.99"}
    assert summaries["2026-12-27"] == {"cop_net": None, "usd_net": None}
    assert summaries["2026-12-26"] == {"cop_net": "0.00", "usd_net": None}


@pytest.mark.django_db
def test_daily_summaries_respects_pagination_completeness_and_active_filters():
    nu, _, arq = _seed_accounts_and_fx()
    client = _auth_client()

    # 3 transactions on 2026-12-28 so limit=2 splits the day across page 1 and page 2
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.INCOME,
        to_account=nu,
        category="Bonus",
        amount=Decimal("100000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Food",
        amount=Decimal("30000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 28),
        transaction_type=TransactionType.EXPENSE,
        from_account=arq,
        category="Software",
        amount=Decimal("15.50"),
        currency=Currency.USD,
        fx_rate=Decimal("4000.000000"),
    )

    # Page 1 with limit=2: still computes FULL day summary for 2026-12-28
    page1 = client.get("/api/transactions/?limit=2&offset=0")
    assert page1.status_code == 200
    assert len(page1.json()["results"]) == 2
    assert page1.json()["daily_summaries"]["2026-12-28"] == {
        "cop_net": "70000.00",
        "usd_net": "-15.50",
    }

    # Filter ?currency=USD -> only usd_net populated, cop_net is None
    usd_only = client.get("/api/transactions/?currency=USD")
    assert usd_only.status_code == 200
    assert usd_only.json()["daily_summaries"]["2026-12-28"] == {
        "cop_net": None,
        "usd_net": "-15.50",
    }

    # Filter ?transaction_type=Expense -> excludes the +100k Income
    exp_only = client.get("/api/transactions/?transaction_type=Expense")
    assert exp_only.status_code == 200
    assert exp_only.json()["daily_summaries"]["2026-12-28"] == {
        "cop_net": "-30000.00",
        "usd_net": "-15.50",
    }
