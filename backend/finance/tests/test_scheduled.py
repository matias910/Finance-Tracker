from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from unittest.mock import patch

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
    ScheduledFrequency,
    ScheduledOccurrence,
    ScheduledOccurrenceStatus,
    ScheduledPostingMode,
    ScheduledTransaction,
    ScheduledTransactionType,
    Transaction,
)
from finance.services.export import build_export_payload
from finance.services.ledger import compute_account_balances
from finance.services.scheduled import (
    compute_initial_next_run_date,
    compute_next_run_date,
    compute_next_run_on_or_after,
    create_scheduled_rule,
    materialize_due_scheduled,
    update_scheduled_rule,
)
from finance.services.sync import get_sync_version
from finance.services.ui_import import import_uploaded_file

User = get_user_model()


# ---------------------------------------------------------------------------
# Pure Recurrence Calendar Math Tests
# ---------------------------------------------------------------------------


def _make_rule(**kwargs) -> ScheduledTransaction:
    defaults = {
        "name": "Test Rule",
        "transaction_type": ScheduledTransactionType.EXPENSE,
        "category": "Bills",
        "amount": Decimal("50000.00"),
        "currency": Currency.COP,
        "frequency": ScheduledFrequency.MONTHLY,
        "day_of_month": 31,
        "start_date": date(2026, 1, 31),
        "posting_mode": ScheduledPostingMode.AUTO,
    }
    defaults.update(kwargs)
    return ScheduledTransaction(**defaults)


def test_monthly_day_31_clamping_across_leap_and_non_leap_years():
    rule = _make_rule(
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=31,
        start_date=date(2027, 1, 31),
    )
    assert compute_initial_next_run_date(rule) == date(2027, 1, 31)
    assert compute_next_run_date(rule, date(2027, 1, 31)) == date(2027, 2, 28)
    assert compute_next_run_date(rule, date(2027, 2, 28)) == date(2027, 3, 31)
    assert compute_next_run_date(rule, date(2027, 3, 31)) == date(2027, 4, 30)

    # 2028 is a leap year -> Feb 29
    assert compute_next_run_date(rule, date(2028, 1, 31)) == date(2028, 2, 29)
    assert compute_next_run_date(rule, date(2028, 2, 29)) == date(2028, 3, 31)


def test_semimonthly_quincenal_alternation_and_february_clamping():
    rule = _make_rule(
        frequency=ScheduledFrequency.SEMIMONTHLY,
        day_of_month=15,
        second_day_of_month=30,
        start_date=date(2027, 1, 1),
    )
    d1 = compute_initial_next_run_date(rule)
    assert d1 == date(2027, 1, 15)
    d2 = compute_next_run_date(rule, d1)
    assert d2 == date(2027, 1, 30)
    d3 = compute_next_run_date(rule, d2)
    assert d3 == date(2027, 2, 15)
    d4 = compute_next_run_date(rule, d3)
    assert d4 == date(2027, 2, 28)
    d5 = compute_next_run_date(rule, d4)
    assert d5 == date(2027, 3, 15)

    # Leap year February 2028 clamps day 30 -> Feb 29
    assert compute_next_run_date(rule, date(2028, 2, 15)) == date(2028, 2, 29)


def test_weekly_biweekly_yearly_once_and_end_date_cutoff():
    weekly = _make_rule(
        frequency=ScheduledFrequency.WEEKLY,
        day_of_month=None,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 10),
    )
    assert compute_initial_next_run_date(weekly) == date(2026, 12, 1)
    assert compute_next_run_date(weekly, date(2026, 12, 1)) == date(2026, 12, 8)
    assert compute_next_run_date(weekly, date(2026, 12, 8)) is None

    biweekly = _make_rule(
        frequency=ScheduledFrequency.BIWEEKLY,
        day_of_month=None,
        start_date=date(2026, 12, 1),
    )
    assert compute_next_run_date(biweekly, date(2026, 12, 1)) == date(2026, 12, 15)

    yearly_leap = _make_rule(
        frequency=ScheduledFrequency.YEARLY,
        day_of_month=29,
        start_date=date(2024, 2, 29),
    )
    assert compute_next_run_date(yearly_leap, date(2024, 2, 29)) == date(2025, 2, 28)
    assert compute_next_run_date(yearly_leap, date(2027, 2, 28)) == date(2028, 2, 29)

    once = _make_rule(
        frequency=ScheduledFrequency.ONCE,
        day_of_month=None,
        start_date=date(2026, 12, 30),
    )
    assert compute_initial_next_run_date(once) == date(2026, 12, 30)
    assert compute_next_run_date(once, date(2026, 12, 30)) is None


def test_compute_next_run_on_or_after_does_not_backfill():
    rule = _make_rule(
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=15,
        start_date=date(2025, 1, 15),
    )
    assert compute_next_run_on_or_after(rule, date(2026, 12, 20)) == date(2027, 1, 15)
    assert compute_next_run_on_or_after(rule, date(2026, 12, 15)) == date(2026, 12, 15)


# ---------------------------------------------------------------------------
# DB Fixtures & Lazy Materialization Tests
# ---------------------------------------------------------------------------


@pytest.fixture
def finance_setup(db):
    user = User.objects.create_user(username="owner", password="strong-password-123")
    cop_main = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("1000000.00"),
        is_available=True,
    )
    cop_savings = Account.objects.create(
        name="PiBank",
        account_type=AccountType.SAVINGS,
        currency=Currency.COP,
        opening_balance=Decimal("500000.00"),
        is_available=False,
    )
    usd_acct = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.BANK,
        currency=Currency.USD,
        opening_balance=Decimal("200.00"),
        is_available=False,
    )
    goal = Goal.objects.create(
        name="Bike",
        target_amount=Decimal("2000000.00"),
        currency=Currency.COP,
        deadline=date(2027, 12, 31),
    )
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("4000.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.MANUAL,
        is_manual_override=True,
        is_active=True,
    )
    client = APIClient()
    client.force_authenticate(user=user)
    return {
        "user": user,
        "client": client,
        "cop_main": cop_main,
        "cop_savings": cop_savings,
        "usd_acct": usd_acct,
        "goal": goal,
    }


@pytest.mark.django_db
def test_auto_materialization_posts_transaction_fires_webhook_and_is_idempotent(finance_setup):
    cop_main = finance_setup["cop_main"]
    initial_version = get_sync_version()

    rule = ScheduledTransaction.objects.create(
        name="Spotify",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=cop_main,
        category="Subscriptions",
        description="",
        amount=Decimal("16900.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=15,
        start_date=date(2026, 12, 15),
        next_run_date=date(2026, 12, 15),
        posting_mode=ScheduledPostingMode.AUTO,
        is_active=True,
    )

    with patch("finance.services.scheduled.notify_sheets_new_transactions") as mock_notify:
        res1 = materialize_due_scheduled(today=date(2026, 12, 30))
        assert res1.auto_posted_count == 1
        assert res1.pending_created_count == 0
        mock_notify.assert_called_once()
        posted_txns = mock_notify.call_args[0][0]
        assert len(posted_txns) == 1
        assert posted_txns[0].description == "Spotify"  # falls back to rule.name
        assert posted_txns[0].amount == Decimal("16900.00")
        assert posted_txns[0].date == date(2026, 12, 15)

    rule.refresh_from_db()
    assert rule.next_run_date == date(2027, 1, 15)
    assert rule.is_active is True
    assert get_sync_version() > initial_version

    balances = compute_account_balances()
    assert balances[cop_main.id] == Decimal("983100.00")

    # Repeated materialization on same date is 100% idempotent
    with patch("finance.services.scheduled.notify_sheets_new_transactions") as mock_notify2:
        res2 = materialize_due_scheduled(today=date(2026, 12, 30))
        assert res2.auto_posted_count == 0
        mock_notify2.assert_not_called()

    assert Transaction.objects.count() == 1
    assert (
        ScheduledOccurrence.objects.filter(
            rule=rule, status=ScheduledOccurrenceStatus.POSTED
        ).count()
        == 1
    )


@pytest.mark.django_db
def test_confirm_mode_creates_pending_occurrence_without_altering_balances(finance_setup):
    cop_main = finance_setup["cop_main"]

    rule = ScheduledTransaction.objects.create(
        name="Rent",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=cop_main,
        category="Housing",
        amount=Decimal("800000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.ONCE,
        start_date=date(2026, 12, 20),
        next_run_date=date(2026, 12, 20),
        posting_mode=ScheduledPostingMode.CONFIRM,
        is_active=True,
    )

    with patch("finance.services.scheduled.notify_sheets_new_transactions") as mock_notify:
        res = materialize_due_scheduled(today=date(2026, 12, 30))
        assert res.auto_posted_count == 0
        assert res.pending_created_count == 1
        mock_notify.assert_not_called()

    # Zero balance corruption!
    assert Transaction.objects.count() == 0
    assert compute_account_balances()[cop_main.id] == Decimal("1000000.00")

    # One-off rule auto-deactivates after materializing its single run
    rule.refresh_from_db()
    assert rule.next_run_date is None
    assert rule.is_active is False

    # Pending occurrence exists
    occ = ScheduledOccurrence.objects.get(rule=rule, scheduled_date=date(2026, 12, 20))
    assert occ.status == ScheduledOccurrenceStatus.PENDING


@pytest.mark.django_db
def test_api_crud_confirm_override_skip_and_delete_preserves_transactions(finance_setup):
    client = finance_setup["client"]
    usd_acct = finance_setup["usd_acct"]
    cop_main = finance_setup["cop_main"]

    # Create a USD confirm-mode rule due today
    today = timezone.localdate()
    create_resp = client.post(
        "/api/scheduled/",
        {
            "name": "Claude Pro",
            "transaction_type": "Expense",
            "from_account": usd_acct.id,
            "category": "Subscriptions",
            "amount": "20.00",
            "currency": "USD",
            "frequency": "monthly",
            "day_of_month": today.day,
            "start_date": today.isoformat(),
            "posting_mode": "confirm",
        },
        format="json",
    )
    assert create_resp.status_code == 201
    rule_id = create_resp.data["id"]

    # GET /api/scheduled/ shows 1 pending occurrence
    list_resp = client.get("/api/scheduled/")
    assert list_resp.status_code == 200
    assert list_resp.data["pending_count"] == 1
    occ_id = list_resp.data["pending_occurrences"][0]["id"]

    # Dashboard includes pending_scheduled_count = 1
    dash_resp = client.get("/api/dashboard/")
    assert dash_resp.status_code == 200
    assert dash_resp.data["pending_scheduled_count"] == 1

    # Confirm with amount & fx_rate override -> creates Transaction + fires webhook
    with patch("finance.services.scheduled.notify_sheets_new_transactions") as mock_notify:
        confirm_resp = client.post(
            f"/api/scheduled/occurrences/{occ_id}/confirm/",
            {
                "amount": "22.50",
                "fx_rate": "4100.000000",
                "description": "Claude Pro + tax",
            },
            format="json",
        )
        assert confirm_resp.status_code == 201
        mock_notify.assert_called_once()

    tx_id = confirm_resp.data["transaction"]["id"]
    tx = Transaction.objects.get(pk=tx_id)
    assert tx.amount == Decimal("22.50")
    assert tx.fx_rate == Decimal("4100.000000")
    assert tx.description == "Claude Pro + tax"

    # Re-confirming returns 409 Conflict
    dup_resp = client.post(f"/api/scheduled/occurrences/{occ_id}/confirm/", {}, format="json")
    assert dup_resp.status_code == 409

    # Deleting the rule leaves the posted Transaction completely intact
    del_resp = client.delete(f"/api/scheduled/{rule_id}/")
    assert del_resp.status_code == 204
    assert Transaction.objects.filter(pk=tx_id).exists()

    # Skip flow: no Transaction created, no webhook fired
    rule2 = create_scheduled_rule(
        {
            "name": "Gym",
            "transaction_type": "Expense",
            "from_account": cop_main,
            "category": "Health",
            "amount": Decimal("120000.00"),
            "currency": Currency.COP,
            "frequency": ScheduledFrequency.MONTHLY,
            "day_of_month": today.day,
            "start_date": today,
            "posting_mode": ScheduledPostingMode.CONFIRM,
        },
        today=today,
    )
    occ2 = ScheduledOccurrence.objects.get(rule=rule2, scheduled_date=today)
    with patch("finance.services.scheduled.notify_sheets_new_transactions") as mock_skip_notify:
        skip_resp = client.post(f"/api/scheduled/occurrences/{occ2.id}/skip/")
        assert skip_resp.status_code == 200
        assert skip_resp.data["status"] == "skipped"
        mock_skip_notify.assert_not_called()

    assert Transaction.objects.count() == 1


@pytest.mark.django_db
def test_pause_resume_advances_without_backfilling_and_export_import_compat(finance_setup):
    cop_main = finance_setup["cop_main"]

    rule = ScheduledTransaction.objects.create(
        name="Internet",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=cop_main,
        category="Utilities",
        amount=Decimal("90000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=10,
        start_date=date(2026, 1, 10),
        next_run_date=date(2026, 3, 10),
        posting_mode=ScheduledPostingMode.AUTO,
        is_active=False,
    )

    # Resuming on Dec 15, 2026 advances next_run_date to Jan 10, 2027 (zero backfill)
    resumed = update_scheduled_rule(rule, {"is_active": True}, today=date(2026, 12, 15))
    assert resumed.next_run_date == date(2027, 1, 10)
    assert Transaction.objects.count() == 0

    # Export includes scheduled_transactions
    payload = build_export_payload()
    assert payload["counts"]["scheduled_transactions"] == 1
    assert payload["scheduled_transactions"][0]["name"] == "Internet"

    # Backward-compatible import of older JSON without scheduled_transactions key
    legacy_payload = {k: v for k, v in payload.items() if k != "scheduled_transactions"}
    result = import_uploaded_file(
        filename="legacy-backup.json",
        raw_bytes=json.dumps(legacy_payload).encode("utf-8"),
        dry_run=True,
    )
    assert result.report.rows_rejected == 0
