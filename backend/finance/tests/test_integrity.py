from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from finance.models import Account, AccountType, Currency, Goal, Transaction, TransactionType
from finance.services.integrity import run_integrity_checks


@pytest.mark.django_db
def test_integrity_ok_with_missing_fx_informational_count() -> None:
    usd = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
    )
    Transaction.objects.create(
        date=date(2026, 12, 8),
        transaction_type=TransactionType.INCOME,
        to_account=usd,
        category="Salary",
        description="USD income",
        amount=Decimal("100.00"),
        currency=Currency.USD,
        fx_rate=None,
    )

    report = run_integrity_checks(reference_rate=Decimal("3431.89389"))
    assert report.status == "OK"
    assert report.missing_fx_usd_count == 1
    assert all(c.passed for c in report.checks)


@pytest.mark.django_db
def test_integrity_flags_unmatched_fx_pair_and_self_transfer_and_duplicates() -> None:
    cop = Account.objects.create(
        name="Checking",
        account_type=AccountType.BANK,
        currency=Currency.COP,
    )
    usd = Account.objects.create(
        name="USD Wallet",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
    )
    goal = Goal.objects.create(
        name="Bike",
        target_amount=Decimal("1000000.00"),
        currency=Currency.COP,
        deadline=date(2027, 6, 30),
    )

    # Check 1: Unmatched FX transfer (only 1 leg)
    Transaction.objects.create(
        date=date(2026, 12, 2),
        transaction_type=TransactionType.TRANSFER,
        from_account=cop,
        amount=Decimal("350000.00"),
        currency=Currency.COP,
        fx_rate=Decimal("3500"),
        transfer_id="FX-BROKEN",
    )
    # Check 2: Account-currency mismatch (USD txn on COP account)
    Transaction.objects.create(
        date=date(2026, 12, 3),
        transaction_type=TransactionType.EXPENSE,
        from_account=cop,
        category="Food",
        amount=Decimal("10.00"),
        currency=Currency.USD,
        fx_rate=Decimal("3500"),
    )
    # Check 3: Missing required category on Expense
    Transaction.objects.create(
        date=date(2026, 12, 4),
        transaction_type=TransactionType.EXPENSE,
        from_account=cop,
        category="",
        amount=Decimal("5000.00"),
        currency=Currency.COP,
    )
    # Check 7: Self-transfer
    Transaction.objects.create(
        date=date(2026, 12, 5),
        transaction_type=TransactionType.TRANSFER,
        from_account=cop,
        to_account=cop,
        amount=Decimal("10000.00"),
        currency=Currency.COP,
    )
    # Check 8: Duplicate transactions
    for _ in range(2):
        Transaction.objects.create(
            date=date(2026, 12, 6),
            transaction_type=TransactionType.EXPENSE,
            from_account=cop,
            category="Food",
            description="Coffee",
            amount=Decimal("8000.00"),
            currency=Currency.COP,
        )
    # Check 9: Duplicate goal allocation across FX pair legs
    Transaction.objects.create(
        date=date(2026, 12, 7),
        transaction_type=TransactionType.TRANSFER,
        from_account=cop,
        amount=Decimal("350000.00"),
        currency=Currency.COP,
        fx_rate=Decimal("3500"),
        transfer_id="FX-DUP-GOAL",
        goal=goal,
    )
    Transaction.objects.create(
        date=date(2026, 12, 7),
        transaction_type=TransactionType.TRANSFER,
        to_account=usd,
        amount=Decimal("100.00"),
        currency=Currency.USD,
        fx_rate=Decimal("3500"),
        transfer_id="FX-DUP-GOAL",
        goal=goal,
    )

    report = run_integrity_checks(reference_rate=Decimal("3500"))
    by_code = {c.code: c for c in report.checks}

    assert report.status == "WARNING"
    assert not by_code["unmatched_fx_split_transfers"].passed
    assert not by_code["account_currency_mismatches"].passed
    assert not by_code["missing_required_fields"].passed
    assert not by_code["self_transfers"].passed
    assert not by_code["potential_duplicate_txns"].passed
    assert not by_code["dup_goal_alloc_fx_pairs"].passed
