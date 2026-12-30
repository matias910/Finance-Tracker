from __future__ import annotations

from decimal import Decimal

from django.db import models
from django.db.models import CheckConstraint, Q, UniqueConstraint
from django.db.models.functions import Lower


class Currency(models.TextChoices):
    COP = "COP", "COP"
    USD = "USD", "USD"


class AccountType(models.TextChoices):
    BANK = "Bank", "Bank"
    SAVINGS = "Savings", "Savings"
    CDT = "CDT", "CDT"
    CASH = "Cash", "Cash"
    RECEIVABLE = "Receivable", "Receivable"
    CREDIT_CARD = "Credit Card", "Credit Card"
    LIABILITY = "Liability", "Liability"


class TransactionType(models.TextChoices):
    EXPENSE = "Expense", "Expense"
    INCOME = "Income", "Income"
    TRANSFER = "Transfer", "Transfer"
    LEND = "Lend", "Lend"
    RETURN = "Return", "Return"


class FxRateSource(models.TextChoices):
    MANUAL = "manual", "Manual"
    CSV_BASELINE = "csv_baseline", "CSV Baseline"
    OPEN_ER_API = "open_er_api", "Open ER API"
    DATOS_GOV_TRM = "datos_gov_trm", "Colombia TRM (datos.gov.co)"


class ImportRowStatus(models.TextChoices):
    ACCEPTED = "accepted", "Accepted"
    REJECTED = "rejected", "Rejected"
    SKIPPED = "skipped", "Skipped"
    WARNING = "warning", "Warning"


class ScheduledTransactionType(models.TextChoices):
    EXPENSE = "Expense", "Expense"
    INCOME = "Income", "Income"
    TRANSFER = "Transfer", "Transfer"


class ScheduledFrequency(models.TextChoices):
    ONCE = "once", "Once"
    WEEKLY = "weekly", "Weekly"
    BIWEEKLY = "biweekly", "Biweekly"
    SEMIMONTHLY = "semimonthly", "Semimonthly"
    MONTHLY = "monthly", "Monthly"
    YEARLY = "yearly", "Yearly"


class ScheduledPostingMode(models.TextChoices):
    AUTO = "auto", "Auto-Post"
    CONFIRM = "confirm", "Confirm to Post"


class ScheduledOccurrenceStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    POSTED = "posted", "Posted"
    SKIPPED = "skipped", "Skipped"


class Account(models.Model):
    name = models.CharField(max_length=120, unique=True)
    account_type = models.CharField(max_length=32, choices=AccountType.choices)
    currency = models.CharField(max_length=3, choices=Currency.choices)
    opening_balance = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    is_available = models.BooleanField(default=False)
    include_in_net_worth = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["display_order", "id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.currency})"


GOAL_ICON_SLUGS: tuple[str, ...] = (
    "target",
    "plane",
    "luggage",
    "bike",
    "car",
    "smartphone",
    "laptop",
    "tablet",
    "headphones",
    "watch",
    "sparkles",
    "home",
    "graduation-cap",
    "shield",
    "music",
    "dumbbell",
    "heart",
    "gift",
    "briefcase",
    "camera",
    "gamepad-2",
    "wallet",
    "landmark",
    "shirt",
    "coffee",
    "flame",
    "compass",
    "piggy-bank",
)

GOAL_COLOR_SLUGS: tuple[str, ...] = (
    "emerald",
    "amber",
    "slate",
    "indigo",
    "terracotta",
    "sage",
    "plum",
    "graphite",
)


class Goal(models.Model):
    name = models.CharField(max_length=120, unique=True)
    target_amount = models.DecimalField(max_digits=18, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Currency.choices)
    deadline = models.DateField()
    icon = models.CharField(max_length=40, blank=True, default="")
    color = models.CharField(max_length=24, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["deadline", "id"]
        constraints = [
            CheckConstraint(
                condition=Q(target_amount__gt=Decimal("0.00")),
                name="goal_target_amount_positive",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.currency})"


class FxRate(models.Model):
    pair = models.CharField(max_length=16, default="USD/COP", db_index=True)
    rate = models.DecimalField(max_digits=18, decimal_places=6)
    observed_at = models.DateTimeField(db_index=True)
    source = models.CharField(max_length=32, choices=FxRateSource.choices)
    is_manual_override = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-observed_at", "-id"]
        constraints = [
            CheckConstraint(
                condition=Q(rate__gt=Decimal("0")),
                name="fx_rate_positive",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.pair} @ {self.rate} ({self.source})"


class ImportBatch(models.Model):
    source_name = models.CharField(max_length=255)
    imported_at = models.DateTimeField(auto_now_add=True)
    dry_run = models.BooleanField(default=False)
    reference_fx_rate = models.DecimalField(
        max_digits=18,
        decimal_places=6,
        null=True,
        blank=True,
    )
    rows_read = models.PositiveIntegerField(default=0)
    rows_accepted = models.PositiveIntegerField(default=0)
    rows_rejected = models.PositiveIntegerField(default=0)
    rows_skipped = models.PositiveIntegerField(default=0)
    warning_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-imported_at", "-id"]

    def __str__(self) -> str:
        mode = "dry-run" if self.dry_run else "commit"
        return f"ImportBatch #{self.pk} ({mode})"


class ImportRowLog(models.Model):
    batch = models.ForeignKey(
        ImportBatch,
        on_delete=models.CASCADE,
        related_name="row_logs",
    )
    source_file = models.CharField(max_length=255)
    row_number = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=ImportRowStatus.choices)
    message = models.TextField(blank=True)
    raw_payload = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.source_file}:{self.row_number} [{self.status}]"


class Transaction(models.Model):
    date = models.DateField(db_index=True)
    transaction_type = models.CharField(
        max_length=16,
        choices=TransactionType.choices,
        db_index=True,
    )
    from_account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="outgoing_transactions",
    )
    to_account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="incoming_transactions",
    )
    category = models.CharField(max_length=120, blank=True)
    description = models.CharField(max_length=255, blank=True)
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Currency.choices)
    goal = models.ForeignKey(
        Goal,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="transactions",
    )
    fx_rate = models.DecimalField(
        max_digits=18,
        decimal_places=6,
        null=True,
        blank=True,
    )
    transfer_id = models.CharField(max_length=64, blank=True, db_index=True)
    source_row_key = models.CharField(
        max_length=128,
        unique=True,
        null=True,
        blank=True,
    )
    import_batch = models.ForeignKey(
        ImportBatch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["date", "id"]
        constraints = [
            CheckConstraint(
                condition=Q(amount__gt=Decimal("0.00")),
                name="txn_amount_positive",
            ),
            CheckConstraint(
                condition=Q(fx_rate__isnull=True) | Q(fx_rate__gt=Decimal("0")),
                name="txn_fx_rate_positive_or_null",
            ),
            CheckConstraint(
                condition=(
                    Q(
                        transaction_type=TransactionType.EXPENSE,
                        from_account__isnull=False,
                        to_account__isnull=True,
                    )
                    | Q(
                        transaction_type=TransactionType.INCOME,
                        from_account__isnull=True,
                        to_account__isnull=False,
                    )
                    | Q(
                        transaction_type__in=[TransactionType.LEND, TransactionType.RETURN],
                        from_account__isnull=False,
                        to_account__isnull=False,
                    )
                    | Q(
                        transaction_type=TransactionType.TRANSFER,
                        from_account__isnull=False,
                        to_account__isnull=False,
                    )
                    | (
                        Q(transaction_type=TransactionType.TRANSFER)
                        & ~Q(transfer_id="")
                        & (
                            Q(from_account__isnull=False, to_account__isnull=True)
                            | Q(from_account__isnull=True, to_account__isnull=False)
                        )
                    )
                ),
                name="txn_valid_account_sides_for_type",
            ),
        ]

    def __str__(self) -> str:
        return f"Txn #{self.pk} {self.date} {self.transaction_type}"


class FinanceSettings(models.Model):
    net_worth_floor_cop = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("10000000.00"),
    )
    sync_version = models.BigIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Finance settings"
        verbose_name_plural = "Finance settings"

    @classmethod
    def get_solo(cls) -> FinanceSettings:
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class ScheduledTransaction(models.Model):
    name = models.CharField(max_length=120)
    transaction_type = models.CharField(
        max_length=16,
        choices=ScheduledTransactionType.choices,
        db_index=True,
    )
    from_account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="outgoing_scheduled_transactions",
    )
    to_account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="incoming_scheduled_transactions",
    )
    category = models.CharField(max_length=120, blank=True, default="")
    goal = models.ForeignKey(
        Goal,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="scheduled_transactions",
    )
    description = models.CharField(max_length=255, blank=True, default="")
    amount = models.DecimalField(max_digits=18, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Currency.choices)
    fx_rate = models.DecimalField(
        max_digits=18,
        decimal_places=6,
        null=True,
        blank=True,
    )
    frequency = models.CharField(
        max_length=16,
        choices=ScheduledFrequency.choices,
    )
    day_of_month = models.PositiveSmallIntegerField(null=True, blank=True)
    second_day_of_month = models.PositiveSmallIntegerField(null=True, blank=True)
    start_date = models.DateField()
    next_run_date = models.DateField(null=True, blank=True, db_index=True)
    end_date = models.DateField(null=True, blank=True)
    posting_mode = models.CharField(
        max_length=16,
        choices=ScheduledPostingMode.choices,
        default=ScheduledPostingMode.CONFIRM,
    )
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_active", "next_run_date", "id"]
        constraints = [
            CheckConstraint(
                condition=Q(amount__gt=Decimal("0.00")),
                name="sched_amount_positive",
            ),
            CheckConstraint(
                condition=Q(fx_rate__isnull=True) | Q(fx_rate__gt=Decimal("0")),
                name="sched_fx_rate_positive_or_null",
            ),
            CheckConstraint(
                condition=Q(day_of_month__isnull=True)
                | Q(day_of_month__gte=1, day_of_month__lte=31),
                name="sched_day_of_month_range",
            ),
            CheckConstraint(
                condition=Q(second_day_of_month__isnull=True)
                | Q(second_day_of_month__gte=1, second_day_of_month__lte=31),
                name="sched_second_day_of_month_range",
            ),
            CheckConstraint(
                condition=(
                    Q(
                        transaction_type=ScheduledTransactionType.EXPENSE,
                        from_account__isnull=False,
                        to_account__isnull=True,
                    )
                    | Q(
                        transaction_type=ScheduledTransactionType.INCOME,
                        from_account__isnull=True,
                        to_account__isnull=False,
                    )
                    | Q(
                        transaction_type=ScheduledTransactionType.TRANSFER,
                        from_account__isnull=False,
                        to_account__isnull=False,
                    )
                ),
                name="sched_valid_account_sides_for_type",
            ),
        ]

    def __str__(self) -> str:
        return f"Scheduled #{self.pk} {self.name} ({self.frequency})"


class ScheduledOccurrence(models.Model):
    rule = models.ForeignKey(
        ScheduledTransaction,
        on_delete=models.CASCADE,
        related_name="occurrences",
    )
    scheduled_date = models.DateField(db_index=True)
    status = models.CharField(
        max_length=16,
        choices=ScheduledOccurrenceStatus.choices,
        default=ScheduledOccurrenceStatus.PENDING,
        db_index=True,
    )
    transaction = models.ForeignKey(
        Transaction,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="scheduled_occurrences",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["scheduled_date", "id"]
        constraints = [
            UniqueConstraint(
                fields=["rule", "scheduled_date"],
                name="uniq_scheduled_rule_date",
            ),
        ]

    def __str__(self) -> str:
        return f"Occurrence #{self.pk} rule={self.rule_id} {self.scheduled_date} [{self.status}]"


class CategoryCap(models.Model):
    category = models.CharField(max_length=120, unique=True)
    monthly_limit_cop = models.DecimalField(max_digits=18, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category", "id"]
        constraints = [
            CheckConstraint(
                condition=Q(monthly_limit_cop__gt=Decimal("0.00")),
                name="category_cap_limit_positive",
            ),
            UniqueConstraint(
                Lower("category"),
                name="uniq_category_cap_lower_category",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.category}: {self.monthly_limit_cop} COP/mo"
