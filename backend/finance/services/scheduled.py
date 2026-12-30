from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.core.exceptions import ValidationError
from django.db import connection
from django.db import transaction as db_transaction
from django.utils import timezone

from finance.models import (
    Currency,
    ScheduledFrequency,
    ScheduledOccurrence,
    ScheduledOccurrenceStatus,
    ScheduledPostingMode,
    ScheduledTransaction,
    ScheduledTransactionType,
    Transaction,
)
from finance.services.fx import (
    FxRateUnavailableError,
    create_transaction,
    resolve_live_fx_rate,
)
from finance.services.money import ZERO, round_half_up, to_decimal
from finance.services.sheets_webhook import notify_sheets_new_transactions

MAX_OCCURRENCES_PER_RULE = 60

SCHEDULE_DEFINING_FIELDS = frozenset(
    {
        "frequency",
        "day_of_month",
        "second_day_of_month",
        "start_date",
        "end_date",
    }
)


class OccurrenceAlreadyResolvedError(ValueError):
    """Raised when attempting to confirm or skip a non-pending occurrence."""


@dataclass(frozen=True)
class MaterializationResult:
    auto_posted_count: int = 0
    pending_created_count: int = 0
    rules_processed: int = 0


def clamp_day(year: int, month: int, day: int) -> date:
    """Return a valid calendar date in (year, month), clamping day to the month's last day."""
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(max(1, day), last_day))


def _next_year_month(year: int, month: int) -> tuple[int, int]:
    if month == 12:
        return year + 1, 1
    return year, month + 1


def _sorted_semimonthly_days(rule: ScheduledTransaction) -> tuple[int, int]:
    first = rule.day_of_month if rule.day_of_month is not None else 15
    second = rule.second_day_of_month if rule.second_day_of_month is not None else 30
    d1, d2 = sorted((first, second))
    return d1, d2


def _apply_end_date(candidate: date | None, end_date: date | None) -> date | None:
    if candidate is None:
        return None
    if end_date is not None and candidate > end_date:
        return None
    return candidate


def compute_initial_next_run_date(rule: ScheduledTransaction) -> date | None:
    """Compute the first valid occurrence date >= rule.start_date (respecting end_date)."""
    start = rule.start_date
    freq = rule.frequency

    if freq in (
        ScheduledFrequency.ONCE,
        ScheduledFrequency.WEEKLY,
        ScheduledFrequency.BIWEEKLY,
    ):
        return _apply_end_date(start, rule.end_date)

    if freq == ScheduledFrequency.MONTHLY:
        anchor_day = rule.day_of_month or start.day
        candidate = clamp_day(start.year, start.month, anchor_day)
        if candidate < start:
            ny, nm = _next_year_month(start.year, start.month)
            candidate = clamp_day(ny, nm, anchor_day)
        return _apply_end_date(candidate, rule.end_date)

    if freq == ScheduledFrequency.SEMIMONTHLY:
        d1, d2 = _sorted_semimonthly_days(rule)
        c1 = clamp_day(start.year, start.month, d1)
        c2 = clamp_day(start.year, start.month, d2)
        if c1 >= start:
            return _apply_end_date(c1, rule.end_date)
        if c2 >= start:
            return _apply_end_date(c2, rule.end_date)
        ny, nm = _next_year_month(start.year, start.month)
        return _apply_end_date(clamp_day(ny, nm, d1), rule.end_date)

    if freq == ScheduledFrequency.YEARLY:
        anchor_month = start.month
        anchor_day = rule.day_of_month or start.day
        candidate = clamp_day(start.year, anchor_month, anchor_day)
        if candidate < start:
            candidate = clamp_day(start.year + 1, anchor_month, anchor_day)
        return _apply_end_date(candidate, rule.end_date)

    raise ValueError(f"Unsupported frequency: {freq}")


def compute_next_run_date(rule: ScheduledTransaction, after_date: date) -> date | None:
    """Compute the next valid occurrence strictly after ``after_date`` (respecting end_date)."""
    freq = rule.frequency

    if freq == ScheduledFrequency.ONCE:
        return None

    if freq == ScheduledFrequency.WEEKLY:
        return _apply_end_date(after_date + timedelta(days=7), rule.end_date)

    if freq == ScheduledFrequency.BIWEEKLY:
        return _apply_end_date(after_date + timedelta(days=14), rule.end_date)

    if freq == ScheduledFrequency.MONTHLY:
        anchor_day = rule.day_of_month or rule.start_date.day
        ny, nm = _next_year_month(after_date.year, after_date.month)
        candidate = clamp_day(ny, nm, anchor_day)
        return _apply_end_date(candidate, rule.end_date)

    if freq == ScheduledFrequency.SEMIMONTHLY:
        d1, d2 = _sorted_semimonthly_days(rule)
        c1 = clamp_day(after_date.year, after_date.month, d1)
        c2 = clamp_day(after_date.year, after_date.month, d2)
        if c1 > after_date:
            return _apply_end_date(c1, rule.end_date)
        if c2 > after_date:
            return _apply_end_date(c2, rule.end_date)
        ny, nm = _next_year_month(after_date.year, after_date.month)
        return _apply_end_date(clamp_day(ny, nm, d1), rule.end_date)

    if freq == ScheduledFrequency.YEARLY:
        anchor_month = rule.start_date.month
        anchor_day = rule.day_of_month or rule.start_date.day
        candidate = clamp_day(after_date.year + 1, anchor_month, anchor_day)
        return _apply_end_date(candidate, rule.end_date)

    raise ValueError(f"Unsupported frequency: {freq}")


def compute_next_run_on_or_after(rule: ScheduledTransaction, min_date: date) -> date | None:
    """Compute the earliest valid occurrence >= ``min_date`` (O(1), no backfilling)."""
    initial = compute_initial_next_run_date(rule)
    if initial is None or initial >= min_date:
        return initial

    freq = rule.frequency

    if freq == ScheduledFrequency.ONCE:
        return None

    if freq in (ScheduledFrequency.WEEKLY, ScheduledFrequency.BIWEEKLY):
        step = 7 if freq == ScheduledFrequency.WEEKLY else 14
        delta_days = (min_date - initial).days
        steps = (delta_days + step - 1) // step
        return _apply_end_date(initial + timedelta(days=steps * step), rule.end_date)

    if freq == ScheduledFrequency.MONTHLY:
        anchor_day = rule.day_of_month or rule.start_date.day
        candidate = clamp_day(min_date.year, min_date.month, anchor_day)
        if candidate < min_date:
            ny, nm = _next_year_month(min_date.year, min_date.month)
            candidate = clamp_day(ny, nm, anchor_day)
        return _apply_end_date(candidate, rule.end_date)

    if freq == ScheduledFrequency.SEMIMONTHLY:
        d1, d2 = _sorted_semimonthly_days(rule)
        c1 = clamp_day(min_date.year, min_date.month, d1)
        c2 = clamp_day(min_date.year, min_date.month, d2)
        if c1 >= min_date:
            return _apply_end_date(c1, rule.end_date)
        if c2 >= min_date:
            return _apply_end_date(c2, rule.end_date)
        ny, nm = _next_year_month(min_date.year, min_date.month)
        return _apply_end_date(clamp_day(ny, nm, d1), rule.end_date)

    if freq == ScheduledFrequency.YEARLY:
        anchor_month = rule.start_date.month
        anchor_day = rule.day_of_month or rule.start_date.day
        candidate = clamp_day(min_date.year, anchor_month, anchor_day)
        if candidate < min_date:
            candidate = clamp_day(min_date.year + 1, anchor_month, anchor_day)
        return _apply_end_date(candidate, rule.end_date)

    raise ValueError(f"Unsupported frequency: {freq}")


def validate_scheduled_rule(rule: ScheduledTransaction) -> None:
    """Validate accounting and calendar invariants for a ScheduledTransaction."""
    errors: dict[str, list[str]] = {}

    if not (rule.name or "").strip():
        errors.setdefault("name", []).append("Name is required.")

    if rule.amount is None or rule.amount <= ZERO:
        errors.setdefault("amount", []).append("Amount must be greater than zero.")

    if rule.fx_rate is not None and rule.fx_rate <= ZERO:
        errors.setdefault("fx_rate", []).append("FX rate must be greater than zero.")

    if rule.from_account is not None and rule.from_account.currency != rule.currency:
        errors.setdefault("from_account", []).append(
            f"Account currency ({rule.from_account.currency}) must match rule currency "
            f"({rule.currency})."
        )

    if rule.to_account is not None and rule.to_account.currency != rule.currency:
        errors.setdefault("to_account", []).append(
            f"Account currency ({rule.to_account.currency}) must match rule currency "
            f"({rule.currency})."
        )

    if (
        rule.from_account_id is not None
        and rule.to_account_id is not None
        and rule.from_account_id == rule.to_account_id
    ):
        errors.setdefault("to_account", []).append("Self-transfers are not allowed.")

    if rule.transaction_type == ScheduledTransactionType.EXPENSE:
        if rule.from_account is None or rule.to_account is not None:
            errors.setdefault("from_account", []).append(
                "Expense rules require from_account and no to_account."
            )
        if not (rule.category or "").strip():
            errors.setdefault("category", []).append("Category is required for Expense.")
    elif rule.transaction_type == ScheduledTransactionType.INCOME:
        if rule.to_account is None or rule.from_account is not None:
            errors.setdefault("to_account", []).append(
                "Income rules require to_account and no from_account."
            )
        if not (rule.category or "").strip():
            errors.setdefault("category", []).append("Category is required for Income.")
    elif rule.transaction_type == ScheduledTransactionType.TRANSFER:
        if rule.from_account is None or rule.to_account is None:
            errors.setdefault("transaction_type", []).append(
                "Transfer rules require both from_account and to_account."
            )
    else:
        errors.setdefault("transaction_type", []).append(
            f"Unsupported transaction_type '{rule.transaction_type}'."
        )

    if rule.day_of_month is not None and not (1 <= rule.day_of_month <= 31):
        errors.setdefault("day_of_month", []).append("day_of_month must be between 1 and 31.")

    if rule.second_day_of_month is not None and not (1 <= rule.second_day_of_month <= 31):
        errors.setdefault("second_day_of_month", []).append(
            "second_day_of_month must be between 1 and 31."
        )

    if rule.frequency == ScheduledFrequency.SEMIMONTHLY:
        d1 = rule.day_of_month
        d2 = rule.second_day_of_month
        if d1 is None or d2 is None:
            errors.setdefault("second_day_of_month", []).append(
                "Semimonthly rules require both day_of_month and second_day_of_month."
            )
        elif d1 == d2:
            errors.setdefault("second_day_of_month", []).append(
                "Semimonthly days must be two distinct days of the month."
            )

    if (
        rule.end_date is not None
        and rule.start_date is not None
        and rule.end_date < rule.start_date
    ):
        errors.setdefault("end_date", []).append("end_date cannot be before start_date.")

    if errors:
        raise ValidationError(errors)


def _create_transaction_from_rule(
    rule: ScheduledTransaction,
    *,
    txn_date: date,
    amount: Decimal | None = None,
    fx_rate: Decimal | None = None,
    description: str | None = None,
    resolved_live_fx_rate: Decimal | None = None,
) -> Transaction:
    effective_amount = to_decimal(amount) if amount is not None else rule.amount
    effective_description = (
        description.strip()
        if description is not None and description.strip()
        else ((rule.description or "").strip() or rule.name.strip())
    )
    effective_fx: Decimal | None = to_decimal(fx_rate) if fx_rate is not None else rule.fx_rate
    if rule.currency == Currency.USD and effective_fx is None:
        effective_fx = resolved_live_fx_rate

    effective_category = (
        ""
        if rule.transaction_type == ScheduledTransactionType.TRANSFER
        else (rule.category or "").strip()
    )

    return create_transaction(
        txn_date=txn_date,
        transaction_type=rule.transaction_type,
        from_account=rule.from_account,
        to_account=rule.to_account,
        category=effective_category,
        description=effective_description,
        amount=effective_amount,
        currency=rule.currency,
        goal=rule.goal,
        fx_rate=effective_fx,
        transfer_id="",
        auto_lock_fx=False,
        validate_domain=True,
    )


def materialize_due_scheduled(
    *,
    today: date | None = None,
    max_occurrences_per_rule: int = MAX_OCCURRENCES_PER_RULE,
) -> MaterializationResult:
    """Idempotently materialize all due scheduled rules up through ``today`` (local date).

    - Fast-path bailout via indexed EXISTS query when nothing is due.
    - Resolves live USD/COP FX rate outside ``transaction.atomic()`` / row locks if any due
      auto-post USD rule lacks a preset ``fx_rate``.
    - Strict ``if created:`` guard on ``ScheduledOccurrence.objects.get_or_create`` prevents
      duplicate postings or reopening previously posted/skipped occurrences.
    """
    resolved_today = today or timezone.localdate()

    due_filter = ScheduledTransaction.objects.filter(
        is_active=True,
        next_run_date__lte=resolved_today,
    )
    if not due_filter.exists():
        return MaterializationResult()

    needs_live_fx = due_filter.filter(
        posting_mode=ScheduledPostingMode.AUTO,
        currency=Currency.USD,
        fx_rate__isnull=True,
    ).exists()

    live_fx_rate: Decimal | None = None
    if needs_live_fx:
        try:
            live_fx_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            live_fx_rate = None

    auto_posted_count = 0
    pending_created_count = 0
    rules_processed = 0
    created_txns: list[Transaction] = []

    with db_transaction.atomic():
        qs = ScheduledTransaction.objects.select_related(
            "from_account",
            "to_account",
            "goal",
        ).filter(
            is_active=True,
            next_run_date__lte=resolved_today,
        )
        if connection.features.has_select_for_update:
            qs = qs.select_for_update(of=("self",))

        due_rules = list(qs.order_by("next_run_date", "id"))
        for rule in due_rules:
            rules_processed += 1
            iterations = 0
            while (
                rule.is_active
                and rule.next_run_date is not None
                and rule.next_run_date <= resolved_today
                and iterations < max_occurrences_per_rule
            ):
                iterations += 1
                due_date = rule.next_run_date

                occ, created = ScheduledOccurrence.objects.get_or_create(
                    rule=rule,
                    scheduled_date=due_date,
                    defaults={"status": ScheduledOccurrenceStatus.PENDING},
                )
                if created:
                    if rule.posting_mode == ScheduledPostingMode.AUTO:
                        tx = _create_transaction_from_rule(
                            rule,
                            txn_date=due_date,
                            resolved_live_fx_rate=live_fx_rate,
                        )
                        occ.status = ScheduledOccurrenceStatus.POSTED
                        occ.transaction = tx
                        occ.resolved_at = timezone.now()
                        occ.save(update_fields=["status", "transaction", "resolved_at"])
                        created_txns.append(tx)
                        auto_posted_count += 1
                    else:
                        pending_created_count += 1

                next_date = compute_next_run_date(rule, due_date)
                if next_date is None:
                    rule.next_run_date = None
                    rule.is_active = False
                else:
                    rule.next_run_date = next_date

            rule.save(update_fields=["next_run_date", "is_active", "updated_at"])

        if created_txns:
            notify_sheets_new_transactions(created_txns)

    return MaterializationResult(
        auto_posted_count=auto_posted_count,
        pending_created_count=pending_created_count,
        rules_processed=rules_processed,
    )


def create_scheduled_rule(
    data: dict[str, Any],
    *,
    today: date | None = None,
) -> ScheduledTransaction:
    """Validate and create a ScheduledTransaction, materializing immediately if due."""
    resolved_today = today or timezone.localdate()

    txn_type = data["transaction_type"]
    freq = data["frequency"]
    start_date: date = data["start_date"]

    day_of_month = data.get("day_of_month")
    second_day_of_month = data.get("second_day_of_month")

    if freq in (ScheduledFrequency.MONTHLY, ScheduledFrequency.YEARLY) and day_of_month is None:
        day_of_month = start_date.day
    elif freq == ScheduledFrequency.SEMIMONTHLY:
        if day_of_month is None:
            day_of_month = 15
        if second_day_of_month is None:
            second_day_of_month = 30

    category = (
        ""
        if txn_type == ScheduledTransactionType.TRANSFER
        else str(data.get("category") or "").strip()
    )

    rule = ScheduledTransaction(
        name=str(data["name"]).strip(),
        transaction_type=txn_type,
        from_account=data.get("from_account"),
        to_account=data.get("to_account"),
        category=category,
        goal=data.get("goal"),
        description=str(data.get("description") or "").strip(),
        amount=to_decimal(data["amount"]),
        currency=data["currency"],
        fx_rate=to_decimal(data["fx_rate"]) if data.get("fx_rate") is not None else None,
        frequency=freq,
        day_of_month=day_of_month,
        second_day_of_month=second_day_of_month,
        start_date=start_date,
        end_date=data.get("end_date"),
        posting_mode=data.get("posting_mode", ScheduledPostingMode.CONFIRM),
        is_active=bool(data.get("is_active", True)),
    )
    validate_scheduled_rule(rule)
    rule.next_run_date = compute_initial_next_run_date(rule)
    if rule.next_run_date is None:
        rule.is_active = False

    rule.full_clean()
    rule.save()

    if rule.is_active and rule.next_run_date is not None and rule.next_run_date <= resolved_today:
        materialize_due_scheduled(today=resolved_today)
        rule.refresh_from_db()

    return rule


def update_scheduled_rule(
    rule: ScheduledTransaction,
    updates: dict[str, Any],
    *,
    today: date | None = None,
) -> ScheduledTransaction:
    """Validate and update a ScheduledTransaction, handling pause/resume and schedule edits."""
    resolved_today = today or timezone.localdate()
    was_active = rule.is_active
    schedule_changed = any(field in updates for field in SCHEDULE_DEFINING_FIELDS)
    start_date_changed = "start_date" in updates and updates["start_date"] != rule.start_date

    for field_name in (
        "name",
        "transaction_type",
        "from_account",
        "to_account",
        "category",
        "goal",
        "description",
        "amount",
        "currency",
        "fx_rate",
        "frequency",
        "day_of_month",
        "second_day_of_month",
        "start_date",
        "end_date",
        "posting_mode",
        "is_active",
    ):
        if field_name not in updates:
            continue
        value = updates[field_name]
        if field_name in ("amount", "fx_rate") and value is not None:
            value = to_decimal(value)
        elif field_name in ("name", "category", "description") and isinstance(value, str):
            value = value.strip()
        setattr(rule, field_name, value)

    if rule.transaction_type == ScheduledTransactionType.TRANSFER:
        rule.category = ""

    if (
        rule.frequency in (ScheduledFrequency.MONTHLY, ScheduledFrequency.YEARLY)
        and rule.day_of_month is None
    ):
        rule.day_of_month = rule.start_date.day

    validate_scheduled_rule(rule)

    resuming = (not was_active) and rule.is_active
    if resuming and not schedule_changed:
        if rule.next_run_date is None or rule.next_run_date < resolved_today:
            rule.next_run_date = compute_next_run_on_or_after(rule, resolved_today)
            if rule.next_run_date is None:
                rule.is_active = False
    elif schedule_changed:
        if start_date_changed:
            rule.next_run_date = compute_initial_next_run_date(rule)
        else:
            rule.next_run_date = compute_next_run_on_or_after(rule, resolved_today)
        if rule.next_run_date is None:
            rule.is_active = False

    rule.full_clean()
    rule.save()

    if rule.is_active and rule.next_run_date is not None and rule.next_run_date <= resolved_today:
        materialize_due_scheduled(today=resolved_today)
        rule.refresh_from_db()

    return rule


def confirm_scheduled_occurrence(
    occurrence_id: int,
    *,
    amount: Decimal | None = None,
    txn_date: date | None = None,
    fx_rate: Decimal | None = None,
    description: str | None = None,
) -> tuple[ScheduledOccurrence, Transaction]:
    """Atomically confirm a pending ScheduledOccurrence into a posted Transaction."""
    # Pre-check outside atomic block so any live FX lookup never happens under a DB row lock.
    occ_preview = (
        ScheduledOccurrence.objects.select_related("rule").filter(pk=occurrence_id).first()
    )
    if occ_preview is None:
        raise ScheduledOccurrence.DoesNotExist("ScheduledOccurrence not found.")

    live_fx_rate: Decimal | None = None
    if (
        occ_preview.rule.currency == Currency.USD
        and fx_rate is None
        and occ_preview.rule.fx_rate is None
    ):
        try:
            live_fx_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            live_fx_rate = None

    with db_transaction.atomic():
        qs = ScheduledOccurrence.objects.select_related(
            "rule",
            "rule__from_account",
            "rule__to_account",
            "rule__goal",
        )
        if connection.features.has_select_for_update:
            qs = qs.select_for_update(of=("self",))

        occ = qs.get(pk=occurrence_id)
        if occ.status != ScheduledOccurrenceStatus.PENDING:
            raise OccurrenceAlreadyResolvedError(f"Occurrence is already {occ.status}.")

        tx = _create_transaction_from_rule(
            occ.rule,
            txn_date=txn_date or occ.scheduled_date,
            amount=amount,
            fx_rate=fx_rate,
            description=description,
            resolved_live_fx_rate=live_fx_rate,
        )
        occ.status = ScheduledOccurrenceStatus.POSTED
        occ.transaction = tx
        occ.resolved_at = timezone.now()
        occ.save(update_fields=["status", "transaction", "resolved_at"])
        notify_sheets_new_transactions([tx])

    return occ, tx


def skip_scheduled_occurrence(occurrence_id: int) -> ScheduledOccurrence:
    """Atomically mark a pending ScheduledOccurrence as skipped (no Transaction or webhook)."""
    with db_transaction.atomic():
        qs = ScheduledOccurrence.objects.select_related(
            "rule",
            "rule__from_account",
            "rule__to_account",
            "rule__goal",
        )
        if connection.features.has_select_for_update:
            qs = qs.select_for_update(of=("self",))

        occ = qs.get(pk=occurrence_id)
        if occ.status != ScheduledOccurrenceStatus.PENDING:
            raise OccurrenceAlreadyResolvedError(f"Occurrence is already {occ.status}.")

        occ.status = ScheduledOccurrenceStatus.SKIPPED
        occ.resolved_at = timezone.now()
        occ.save(update_fields=["status", "resolved_at"])

    return occ


def get_pending_scheduled_count() -> int:
    """Return the count of pending scheduled occurrences awaiting user confirmation."""
    return ScheduledOccurrence.objects.filter(
        status=ScheduledOccurrenceStatus.PENDING,
    ).count()


def _scheduled_rule_amount_cop(
    rule: ScheduledTransaction,
    reference_rate: Decimal | None,
) -> Decimal:
    if rule.currency == Currency.COP:
        return rule.amount
    rate = rule.fx_rate if rule.fx_rate is not None else reference_rate
    if rate is None or rate <= ZERO:
        return ZERO
    return rule.amount * rate


def compute_upcoming_month_scheduled_expenses(
    reference_rate: Decimal | None,
    *,
    as_of_date: date | None = None,
) -> tuple[Decimal, int]:
    """Compute remaining scheduled Expense outflows (COP) and count for the current month.

    Includes:
    - All currently ``pending`` Expense ``ScheduledOccurrence`` items (overdue or due today).
    - Future projected runs of active Expense ``ScheduledTransaction`` rules in
      ``(today .. end_of_current_month]``, stepping from each rule's ``next_run_date``
      and deduplicating against already-materialized occurrences.
    Strictly excludes Income and Transfer rules.
    """
    today = as_of_date or timezone.localdate()
    last_day = calendar.monthrange(today.year, today.month)[1]
    month_end = date(today.year, today.month, last_day)

    total_cop = ZERO
    count = 0
    counted_pairs: set[tuple[int, date]] = set()

    pending_expenses = ScheduledOccurrence.objects.select_related("rule").filter(
        status=ScheduledOccurrenceStatus.PENDING,
        rule__transaction_type=ScheduledTransactionType.EXPENSE,
    )
    for occ in pending_expenses:
        total_cop += _scheduled_rule_amount_cop(occ.rule, reference_rate)
        count += 1
        counted_pairs.add((occ.rule_id, occ.scheduled_date))

    active_expense_rules = list(
        ScheduledTransaction.objects.filter(
            is_active=True,
            transaction_type=ScheduledTransactionType.EXPENSE,
            next_run_date__isnull=False,
            next_run_date__lte=month_end,
        )
    )
    if active_expense_rules:
        rule_ids = [r.id for r in active_expense_rules]
        existing_future_pairs = set(
            ScheduledOccurrence.objects.filter(
                rule_id__in=rule_ids,
                scheduled_date__gt=today,
                scheduled_date__lte=month_end,
            ).values_list("rule_id", "scheduled_date")
        )
        tomorrow = today + timedelta(days=1)

        for rule in active_expense_rules:
            cursor = rule.next_run_date
            if cursor is None:
                continue
            if cursor <= today:
                cursor = compute_next_run_on_or_after(rule, tomorrow)
            steps = 0
            while cursor is not None and cursor <= month_end and steps < 31:
                pair = (rule.id, cursor)
                if pair not in counted_pairs and pair not in existing_future_pairs:
                    total_cop += _scheduled_rule_amount_cop(rule, reference_rate)
                    count += 1
                    counted_pairs.add(pair)
                cursor = compute_next_run_date(rule, cursor)
                steps += 1

    return round_half_up(total_cop, places=2), count
