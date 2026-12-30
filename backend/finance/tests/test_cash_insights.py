from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from finance.models import (
    Account,
    AccountType,
    CategoryCap,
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
    TransactionType,
)
from finance.services.dashboard import build_dashboard_report, compute_cash_reality
from finance.services.export import build_export_payload
from finance.services.fx import FxRateSnapshot
from finance.services.scheduled import compute_upcoming_month_scheduled_expenses
from finance.services.sync import get_sync_version
from finance.services.ui_import import import_uploaded_file


def _auth_client() -> APIClient:
    user_model = get_user_model()
    user, _ = user_model.objects.get_or_create(username="owner_m72")
    user.set_password("StrongPassword!123")
    user.save()
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _fx_snapshot(rate: str = "4000.000000") -> FxRateSnapshot:
    now = timezone.now()
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal(rate),
        observed_at=now,
        source=FxRateSource.MANUAL,
        is_manual_override=True,
        is_active=True,
    )
    return FxRateSnapshot(
        pair="USD/COP",
        rate=Decimal(rate),
        observed_at=now,
        source=FxRateSource.MANUAL,
        is_manual_override=True,
        is_stale=False,
        ttl_seconds=14400,
    )


@pytest.mark.django_db
def test_uncommitted_cash_respects_liquid_goal_reserves_and_month_scheduled_expenses():
    fx = _fx_snapshot("4000.000000")
    as_of = date(2026, 12, 10)

    nu = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("2000000.00"),
        is_available=True,
    )
    pibank = Account.objects.create(
        name="PiBank",
        account_type=AccountType.SAVINGS,
        currency=Currency.COP,
        opening_balance=Decimal("5000000.00"),
        is_available=False,
    )
    arq = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.BANK,
        currency=Currency.USD,
        opening_balance=Decimal("500.00"),
        is_available=False,
    )

    # Active COP goal funded inside liquid Nu Main (MUST deduct 300,000)
    liquid_goal = Goal.objects.create(
        name="Laptop",
        target_amount=Decimal("1500000.00"),
        currency=Currency.COP,
        deadline=date(2027, 2, 28),  # Dec, Jan, Feb = 3 months -> req_monthly = 400,000
    )
    Transaction.objects.create(
        date=date(2026, 12, 2),
        transaction_type=TransactionType.INCOME,
        to_account=nu,
        category="Bonus",
        amount=Decimal("300000.00"),
        currency=Currency.COP,
        goal=liquid_goal,
    )

    # Active COP goal funded inside locked PiBank (MUST NOT double-count against available_cop)
    locked_goal = Goal.objects.create(
        name="Emergency",
        target_amount=Decimal("6000000.00"),
        currency=Currency.COP,
        deadline=date(2027, 3, 31),  # 4 months; remaining 5,000,000 -> req_monthly = 1,250,000
    )
    Transaction.objects.create(
        date=date(2026, 12, 3),
        transaction_type=TransactionType.INCOME,
        to_account=pibank,
        category="Interest",
        amount=Decimal("1000000.00"),
        currency=Currency.COP,
        goal=locked_goal,
    )

    # Completed goal in Nu Main (remaining == 0 -> NOT active -> NOT deducted)
    done_goal = Goal.objects.create(
        name="Headphones",
        target_amount=Decimal("200000.00"),
        currency=Currency.COP,
        deadline=date(2026, 12, 31),
    )
    Transaction.objects.create(
        date=date(2026, 12, 4),
        transaction_type=TransactionType.INCOME,
        to_account=nu,
        category="Gift",
        amount=Decimal("200000.00"),
        currency=Currency.COP,
        goal=done_goal,
    )
    # Nu Main balance is now 2,000,000 + 300,000 + 200,000 = 2,500,000 COP

    # 1. Pending Expense occurrence (overdue Dec 5, COP 100,000) -> INCLUDED
    pending_rule = ScheduledTransaction.objects.create(
        name="Internet",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=nu,
        category="Utilities",
        amount=Decimal("100000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=5,
        start_date=date(2026, 11, 5),
        next_run_date=date(2027, 1, 5),
        posting_mode=ScheduledPostingMode.CONFIRM,
        is_active=True,
    )
    ScheduledOccurrence.objects.create(
        rule=pending_rule,
        scheduled_date=date(2026, 12, 5),
        status=ScheduledOccurrenceStatus.PENDING,
    )

    # 2. Future projected COP Expense in Dec (semimonthly 15 & 30, 200k each -> 400k, count +2)
    ScheduledTransaction.objects.create(
        name="Gym & Trainer",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=nu,
        category="Health",
        amount=Decimal("200000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.SEMIMONTHLY,
        day_of_month=15,
        second_day_of_month=30,
        start_date=date(2026, 12, 1),
        next_run_date=date(2026, 12, 15),
        posting_mode=ScheduledPostingMode.AUTO,
        is_active=True,
    )

    # 3. Future projected USD Expense with live FX fallback ($25 * 4000 = 100,000, count +1)
    ScheduledTransaction.objects.create(
        name="Cloud Hosting",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=arq,
        category="Software",
        amount=Decimal("25.00"),
        currency=Currency.USD,
        fx_rate=None,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=20,
        start_date=date(2026, 12, 20),
        next_run_date=date(2026, 12, 20),
        posting_mode=ScheduledPostingMode.AUTO,
        is_active=True,
    )

    # 4. Excluded: Income rule, Transfer rule, and Next-Month Expense rule
    ScheduledTransaction.objects.create(
        name="Salary",
        transaction_type=ScheduledTransactionType.INCOME,
        to_account=nu,
        category="Salary",
        amount=Decimal("4000000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=15,
        start_date=date(2026, 12, 15),
        next_run_date=date(2026, 12, 15),
        is_active=True,
    )
    ScheduledTransaction.objects.create(
        name="Save to PiBank",
        transaction_type=ScheduledTransactionType.TRANSFER,
        from_account=nu,
        to_account=pibank,
        amount=Decimal("500000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=18,
        start_date=date(2026, 12, 18),
        next_run_date=date(2026, 12, 18),
        is_active=True,
    )
    ScheduledTransaction.objects.create(
        name="January Insurance",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=nu,
        category="Insurance",
        amount=Decimal("999000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=5,
        start_date=date(2027, 1, 5),
        next_run_date=date(2027, 1, 5),
        is_active=True,
    )

    report = build_dashboard_report(
        fx_snapshot=fx,
        period_preset="this_month",
        as_of_date=as_of,
    )
    cr = report.cash_reality
    assert cr.available_cop == Decimal("2500000.00")
    assert cr.active_goals_reserved_cop == Decimal("300000.00")
    assert cr.upcoming_scheduled_expenses_cop == Decimal("600000.00")
    assert cr.upcoming_scheduled_count == 4
    assert cr.uncommitted_cop == Decimal("1600000.00")
    # Monthly pace: Laptop (400,000) + Emergency (1,250,000) = 1,650,000 (informational only)
    assert cr.active_goals_monthly_pace_cop == Decimal("1650000.00")


@pytest.mark.django_db
def test_uncommitted_cash_allows_honest_negative_and_handles_null_fx_safely():
    nu = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("200000.00"),
        is_available=True,
    )
    arq = Account.objects.create(
        name="Arq USD",
        account_type=AccountType.BANK,
        currency=Currency.USD,
        opening_balance=Decimal("100.00"),
        is_available=False,
    )
    ScheduledTransaction.objects.create(
        name="Rent",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=nu,
        category="Housing",
        amount=Decimal("500000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=25,
        start_date=date(2026, 12, 25),
        next_run_date=date(2026, 12, 25),
        is_active=True,
    )
    ScheduledTransaction.objects.create(
        name="USD Sub without FX",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=arq,
        category="Software",
        amount=Decimal("10.00"),
        currency=Currency.USD,
        fx_rate=None,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=26,
        start_date=date(2026, 12, 26),
        next_run_date=date(2026, 12, 26),
        is_active=True,
    )

    # Null FX reference rate must not raise
    upcoming, count = compute_upcoming_month_scheduled_expenses(
        reference_rate=None, as_of_date=date(2026, 12, 10)
    )
    assert upcoming == Decimal("500000.00")
    assert count == 2

    cr = compute_cash_reality(
        available_cop=Decimal("200000.00"),
        active_goals=[],
        reference_rate=None,
        as_of_date=date(2026, 12, 10),
    )
    assert cr.uncommitted_cop == Decimal("-300000.00")


@pytest.mark.django_db
def test_category_cap_crud_validation_upsert_and_sync_version():
    anon = APIClient()
    assert anon.get("/api/category-caps/").status_code == 403

    nu = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("1000000.00"),
        is_available=True,
    )
    # Define Expense categories across both Transaction and ScheduledTransaction
    Transaction.objects.create(
        date=date(2026, 12, 1),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Dining",
        amount=Decimal("50000.00"),
        currency=Currency.COP,
    )
    ScheduledTransaction.objects.create(
        name="Bus Pass",
        transaction_type=ScheduledTransactionType.EXPENSE,
        from_account=nu,
        category="Transport",
        amount=Decimal("80000.00"),
        currency=Currency.COP,
        frequency=ScheduledFrequency.MONTHLY,
        day_of_month=1,
        start_date=date(2026, 12, 1),
        next_run_date=date(2027, 1, 1),
        is_active=True,
    )
    # Income-only category must NOT be accepted for Expense caps
    Transaction.objects.create(
        date=date(2026, 12, 1),
        transaction_type=TransactionType.INCOME,
        to_account=nu,
        category="Salary",
        amount=Decimal("3000000.00"),
        currency=Currency.COP,
    )

    client = _auth_client()
    v0 = get_sync_version()

    # Reject non-positive, blank, unknown, and Income-only category names
    assert (
        client.post(
            "/api/category-caps/",
            {"category": "Dining", "monthly_limit_cop": "0.00"},
            format="json",
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/category-caps/",
            {"category": "   ", "monthly_limit_cop": "100000.00"},
            format="json",
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/category-caps/",
            {"category": "MadeUpCategory", "monthly_limit_cop": "100000.00"},
            format="json",
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/category-caps/",
            {"category": "Salary", "monthly_limit_cop": "100000.00"},
            format="json",
        ).status_code
        == 400
    )

    # Create with surrounding whitespace & mixed case -> normalized to canonical "Dining"
    created = client.post(
        "/api/category-caps/",
        {"category": "  dining  ", "monthly_limit_cop": "450000.00"},
        format="json",
    )
    assert created.status_code == 201
    cap_id = created.data["id"]
    assert created.data["category"] == "Dining"
    assert created.data["monthly_limit_cop"] == "450000.00"
    v1 = get_sync_version()
    assert v1 > v0

    # Case-insensitive upsert updates existing cap instead of duplicating
    upserted = client.post(
        "/api/category-caps/",
        {"category": "DINING", "monthly_limit_cop": "500000.00"},
        format="json",
    )
    assert upserted.status_code == 200
    assert upserted.data["id"] == cap_id
    assert upserted.data["category"] == "Dining"
    assert upserted.data["monthly_limit_cop"] == "500000.00"
    assert CategoryCap.objects.count() == 1

    # Create second cap from ScheduledTransaction Expense category & test PATCH duplicate rejection
    other = client.post(
        "/api/category-caps/",
        {"category": "Transport", "monthly_limit_cop": "300000.00"},
        format="json",
    )
    assert other.status_code == 201

    dup_patch = client.patch(
        f"/api/category-caps/{other.data['id']}/",
        {"category": "DINING"},
        format="json",
    )
    assert dup_patch.status_code == 400

    # Valid PATCH
    patched = client.patch(
        f"/api/category-caps/{cap_id}/",
        {"monthly_limit_cop": "550000.00"},
        format="json",
    )
    assert patched.status_code == 200
    assert patched.data["monthly_limit_cop"] == "550000.00"

    # List ordered by category
    listed = client.get("/api/category-caps/")
    assert listed.status_code == 200
    assert [row["category"] for row in listed.data] == ["Dining", "Transport"]

    # Delete bumps sync_version
    v2 = get_sync_version()
    deleted = client.delete(f"/api/category-caps/{cap_id}/")
    assert deleted.status_code == 204
    assert get_sync_version() > v2


@pytest.mark.django_db
def test_dashboard_category_caps_thresholds_and_multi_month_nulling():
    _fx_snapshot("4000.000000")
    client = _auth_client()

    nu = Account.objects.create(
        name="Nu Main",
        account_type=AccountType.BANK,
        currency=Currency.COP,
        opening_balance=Decimal("5000000.00"),
        is_available=True,
    )
    # 3 capped categories (ok: 50%, warning: 85%, exceeded: 120%) + 1 uncapped
    CategoryCap.objects.create(category="Groceries", monthly_limit_cop=Decimal("1000000.00"))
    CategoryCap.objects.create(category="Dining", monthly_limit_cop=Decimal("500000.00"))
    CategoryCap.objects.create(category="Entertainment", monthly_limit_cop=Decimal("200000.00"))

    Transaction.objects.create(
        date=date(2026, 12, 5),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Groceries",
        amount=Decimal("500000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 6),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Dining",
        amount=Decimal("425000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 7),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Entertainment",
        amount=Decimal("240000.00"),
        currency=Currency.COP,
    )
    Transaction.objects.create(
        date=date(2026, 12, 8),
        transaction_type=TransactionType.EXPENSE,
        from_account=nu,
        category="Misc",
        amount=Decimal("50000.00"),
        currency=Currency.COP,
    )

    # Single calendar month -> cap fields populated
    month_resp = client.get("/api/dashboard/?period=this_month&as_of_date=2026-12-15")
    assert month_resp.status_code == 200
    data = month_resp.json()
    assert "cash_reality" in data
    by_cat = {r["category"]: r for r in data["spending_by_category"]}

    assert by_cat["Groceries"]["cap_limit_cop"] == "1000000.00"
    assert by_cat["Groceries"]["cap_pct"] == "50.0"
    assert by_cat["Groceries"]["cap_remaining_cop"] == "500000.00"
    assert by_cat["Groceries"]["cap_status"] == "ok"

    assert by_cat["Dining"]["cap_pct"] == "85.0"
    assert by_cat["Dining"]["cap_remaining_cop"] == "75000.00"
    assert by_cat["Dining"]["cap_status"] == "warning"

    assert by_cat["Entertainment"]["cap_pct"] == "120.0"
    assert by_cat["Entertainment"]["cap_remaining_cop"] == "-40000.00"
    assert by_cat["Entertainment"]["cap_status"] == "exceeded"

    assert by_cat["Misc"]["cap_limit_cop"] is None
    assert by_cat["Misc"]["cap_pct"] is None
    assert by_cat["Misc"]["cap_status"] is None

    # All Time -> cap fields MUST be null
    all_resp = client.get("/api/dashboard/?period=all_time&as_of_date=2026-12-15")
    assert all_resp.status_code == 200
    for row in all_resp.json()["spending_by_category"]:
        assert row["cap_limit_cop"] is None
        assert row["cap_pct"] is None
        assert row["cap_remaining_cop"] is None
        assert row["cap_status"] is None

    # Multi-month custom range -> cap fields MUST be null
    multi_resp = client.get(
        "/api/dashboard/?period=custom&start_date=2026-11-01&end_date=2026-12-31"
    )
    assert multi_resp.status_code == 200
    for row in multi_resp.json()["spending_by_category"]:
        assert row["cap_limit_cop"] is None


@pytest.mark.django_db
def test_category_caps_export_import_roundtrip_and_backward_compatibility():
    CategoryCap.objects.create(category="Dining", monthly_limit_cop=Decimal("450000.00"))
    payload = build_export_payload()
    assert payload["counts"]["category_caps"] == 1
    assert payload["category_caps"][0]["category"] == "Dining"
    assert payload["category_caps"][0]["monthly_limit_cop"] == "450000.00"

    # Wipe and re-import JSON export
    CategoryCap.objects.all().delete()
    raw_bytes = json.dumps(payload).encode("utf-8")
    result = import_uploaded_file(filename="backup.json", raw_bytes=raw_bytes, dry_run=False)
    assert result.report.rows_rejected == 0
    assert CategoryCap.objects.count() == 1
    assert CategoryCap.objects.get().monthly_limit_cop == Decimal("450000.00")

    # Re-importing same backup skips duplicate cleanly
    dup_result = import_uploaded_file(filename="backup.json", raw_bytes=raw_bytes, dry_run=False)
    assert dup_result.report.rows_rejected == 0
    assert dup_result.report.rows_skipped >= 1

    # Backward compatibility: older backup without category_caps key imports cleanly
    legacy_payload = {
        "schema_version": 1,
        "accounts": [],
        "goals": [],
        "transactions": [],
        "fx_rates": [],
    }
    legacy_res = import_uploaded_file(
        filename="legacy.json",
        raw_bytes=json.dumps(legacy_payload).encode("utf-8"),
        dry_run=False,
    )
    assert legacy_res.report.rows_rejected == 0
    assert legacy_res.report.warning_count == 0
