from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from django.db import IntegrityError
from django.utils import timezone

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
from finance.services.dashboard import compute_period_cash_flow, resolve_period_bounds
from finance.services.fx import create_transaction, resolve_cop_equivalent
from finance.services.goals import compute_goal_metrics
from finance.services.ledger import compute_account_balances, compute_current_position
from finance.services.money import round_half_up, to_decimal


def test_money_rejects_binary_float() -> None:
    with pytest.raises(TypeError):
        to_decimal(12.34)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        round_half_up(12.34)  # type: ignore[arg-type]


@pytest.mark.django_db
def test_new_usd_transaction_auto_locks_reference_fx_rate() -> None:
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3500.250000"),
        observed_at=timezone.now(),
        source=FxRateSource.MANUAL,
    )
    usd_acc = Account.objects.create(
        name="USD Vault",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
        opening_balance=Decimal("100.00"),
    )

    txn = create_transaction(
        txn_date=date(2026, 12, 29),
        transaction_type=TransactionType.INCOME,
        to_account=usd_acc,
        category="Salary",
        description="Client invoice",
        amount=Decimal("200.50"),
        currency=Currency.USD,
    )

    assert txn.fx_rate == Decimal("3500.250000")
    # Even if live rate changes later, COP equivalent uses locked fx_rate
    assert resolve_cop_equivalent(txn, reference_rate=Decimal("4000.00")) == Decimal("701800.125")


@pytest.mark.django_db
def test_transfers_and_lending_excluded_from_cash_flow() -> None:
    checking = Account.objects.create(
        name="Checking",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("1000000.00"),
        is_available=True,
    )
    lent = Account.objects.create(
        name="Money Lent",
        account_type=AccountType.RECEIVABLE,
        currency=Currency.COP,
        opening_balance=Decimal("0.00"),
    )
    borrowed = Account.objects.create(
        name="Money Borrowed",
        account_type=AccountType.LIABILITY,
        currency=Currency.COP,
        opening_balance=Decimal("0.00"),
    )

    create_transaction(
        txn_date=date(2026, 12, 1),
        transaction_type=TransactionType.LEND,
        from_account=checking,
        to_account=lent,
        category="Lend Money",
        amount=Decimal("200000.00"),
        currency=Currency.COP,
    )
    create_transaction(
        txn_date=date(2026, 12, 2),
        transaction_type=TransactionType.RETURN,
        from_account=lent,
        to_account=checking,
        category="Money Returned",
        amount=Decimal("150000.00"),
        currency=Currency.COP,
    )
    create_transaction(
        txn_date=date(2026, 12, 3),
        transaction_type=TransactionType.LEND,
        from_account=borrowed,
        to_account=checking,
        category="Lend Money",
        amount=Decimal("500000.00"),
        currency=Currency.COP,
    )
    create_transaction(
        txn_date=date(2026, 12, 4),
        transaction_type=TransactionType.RETURN,
        from_account=checking,
        to_account=borrowed,
        category="Money Returned",
        amount=Decimal("500000.00"),
        currency=Currency.COP,
    )

    balances = compute_account_balances()
    assert balances[checking.id] == Decimal("950000.00")
    assert balances[lent.id] == Decimal("50000.00")
    assert balances[borrowed.id] == Decimal("0.00")

    cf = compute_period_cash_flow(
        reference_rate=Decimal("3500"),
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 31),
    )
    assert cf.income_cop == Decimal("0.00")
    assert cf.expenses_cop == Decimal("0.00")
    assert cf.transaction_count == 4


@pytest.mark.django_db
def test_goal_direct_spend_from_reserved_account_no_double_count() -> None:
    checking = Account.objects.create(
        name="Checking",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("2000000.00"),
    )
    pibank = Account.objects.create(
        name="PiBank",
        account_type=AccountType.SAVINGS,
        currency=Currency.COP,
        opening_balance=Decimal("0.00"),
    )
    goal = Goal.objects.create(
        name="Motorcycle",
        target_amount=Decimal("1000000.00"),
        currency=Currency.COP,
        deadline=date(2027, 3, 31),
    )

    # Reserve 600,000 in PiBank for Motorcycle
    create_transaction(
        txn_date=date(2026, 12, 1),
        transaction_type=TransactionType.TRANSFER,
        from_account=checking,
        to_account=pibank,
        category="Transfer",
        amount=Decimal("600000.00"),
        currency=Currency.COP,
        goal=goal,
    )
    # Spend 250,000 directly from PiBank toward Motorcycle
    create_transaction(
        txn_date=date(2026, 12, 10),
        transaction_type=TransactionType.EXPENSE,
        from_account=pibank,
        category="Personal",
        amount=Decimal("250000.00"),
        currency=Currency.COP,
        goal=goal,
    )

    metrics = compute_goal_metrics(
        reference_rate=Decimal("3500"),
        as_of_date=date(2026, 12, 29),
    )[0]
    assert metrics.reserved == Decimal("350000.00")
    assert metrics.spent == Decimal("250000.00")
    assert metrics.progress == Decimal("600000.00")
    assert metrics.remaining == Decimal("400000.00")
    assert metrics.progress_pct == Decimal("60.0")
    # 4 inclusive months (Dec, Jan, Feb, Mar): 400,000 / 4 = 100,000.00
    assert metrics.req_monthly == Decimal("100000.00")


@pytest.mark.django_db
def test_goal_fx_pair_deduplication_and_req_monthly_rounding() -> None:
    cop_acc = Account.objects.create(
        name="Checking",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("5000000.00"),
    )
    usd_acc = Account.objects.create(
        name="USD Vault",
        account_type=AccountType.SAVINGS,
        currency=Currency.USD,
        opening_balance=Decimal("0.00"),
    )
    goal = Goal.objects.create(
        name="Laptop",
        target_amount=Decimal("500.00"),
        currency=Currency.USD,
        deadline=date(2027, 6, 30),  # 7 inclusive months from Dec 2026
    )

    # Both legs of FX-100 tagged with the same Goal -> must count only once ($200)
    create_transaction(
        txn_date=date(2026, 12, 5),
        transaction_type=TransactionType.TRANSFER,
        from_account=cop_acc,
        category="Transfer",
        amount=Decimal("700000.00"),
        currency=Currency.COP,
        fx_rate=Decimal("3500"),
        transfer_id="FX-100",
        goal=goal,
    )
    create_transaction(
        txn_date=date(2026, 12, 5),
        transaction_type=TransactionType.TRANSFER,
        to_account=usd_acc,
        category="Transfer",
        amount=Decimal("200.00"),
        currency=Currency.USD,
        fx_rate=Decimal("3500"),
        transfer_id="FX-100",
        goal=goal,
    )

    metrics = compute_goal_metrics(
        reference_rate=Decimal("3500"),
        as_of_date=date(2026, 12, 29),
    )[0]
    assert metrics.reserved == Decimal("200.00")
    assert metrics.progress == Decimal("200.00")
    assert metrics.remaining == Decimal("300.00")
    # 300 / 7 = 42.85714... -> 42.86 (ROUND_HALF_UP)
    assert metrics.req_monthly == Decimal("42.86")


@pytest.mark.django_db
def test_db_check_constraint_blocks_unlinked_single_sided_transfer() -> None:
    acc = Account.objects.create(
        name="Checking",
        account_type=AccountType.BANK,
        currency=Currency.COP,
    )
    with pytest.raises(IntegrityError):
        Transaction.objects.create(
            date=date(2026, 12, 10),
            transaction_type=TransactionType.TRANSFER,
            from_account=acc,
            to_account=None,
            amount=Decimal("10000.00"),
            currency=Currency.COP,
            transfer_id="",
        )


@pytest.mark.django_db
def test_deterministic_period_bounds_and_net_worth_floor() -> None:
    start, end = resolve_period_bounds("This Month", as_of_date=date(2026, 12, 29))
    assert start == date(2026, 12, 1)
    assert end == date(2026, 12, 31)

    Account.objects.create(
        name="Checking",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("5000000.00"),
        is_available=True,
        include_in_net_worth=True,
    )
    pos = compute_current_position(reference_rate=Decimal("3500"))
    assert pos.net_worth_cop == Decimal("5000000.00")
    assert pos.buffer_cop == Decimal("-5000000.00")
    assert pos.floor_status == "WARNING"
