from __future__ import annotations

from decimal import Decimal

from rest_framework import serializers

from finance.models import (
    GOAL_COLOR_SLUGS,
    GOAL_ICON_SLUGS,
    Account,
    AccountType,
    CategoryCap,
    Currency,
    FinanceSettings,
    Goal,
    ScheduledFrequency,
    ScheduledOccurrence,
    ScheduledPostingMode,
    ScheduledTransaction,
    ScheduledTransactionType,
    Transaction,
    TransactionType,
)
from finance.services.dashboard import get_defined_expense_categories
from finance.services.fx import resolve_cop_equivalent
from finance.services.money import ZERO


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class UserSerializer(serializers.Serializer):
    authenticated = serializers.BooleanField()
    username = serializers.CharField()
    email = serializers.EmailField(allow_blank=True)


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs: dict) -> dict:
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": ["New passwords do not match."]})
        return attrs


class FxRateSnapshotSerializer(serializers.Serializer):
    pair = serializers.CharField()
    rate = serializers.DecimalField(max_digits=18, decimal_places=6, coerce_to_string=True)
    observed_at = serializers.DateTimeField()
    source = serializers.CharField()
    is_manual_override = serializers.BooleanField()
    is_stale = serializers.BooleanField()
    ttl_seconds = serializers.IntegerField()
    last_error = serializers.CharField(allow_null=True)


class FxOverrideInputSerializer(serializers.Serializer):
    rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        min_value=Decimal("0.000001"),
        coerce_to_string=True,
    )


class AccountSerializer(serializers.ModelSerializer):
    opening_balance = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        coerce_to_string=True,
        default=ZERO,
    )
    current_balance = serializers.SerializerMethodField()

    class Meta:
        model = Account
        fields = [
            "id",
            "name",
            "account_type",
            "currency",
            "opening_balance",
            "current_balance",
            "is_available",
            "include_in_net_worth",
            "is_active",
            "display_order",
        ]

    def get_current_balance(self, obj: Account) -> str:
        balances: dict[int, Decimal] = self.context.get("balances", {})
        bal = balances.get(obj.id, obj.opening_balance)
        return str(bal)


class AccountWriteSerializer(serializers.ModelSerializer):
    account_type = serializers.ChoiceField(choices=AccountType.choices)
    currency = serializers.ChoiceField(choices=Currency.choices)
    opening_balance = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        coerce_to_string=True,
        required=False,
        default=ZERO,
    )

    class Meta:
        model = Account
        fields = [
            "id",
            "name",
            "account_type",
            "currency",
            "opening_balance",
            "is_available",
            "include_in_net_worth",
            "is_active",
            "display_order",
        ]
        read_only_fields = ["id"]


class TransactionReadSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    fx_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        allow_null=True,
        coerce_to_string=True,
    )
    from_account_name = serializers.SerializerMethodField()
    to_account_name = serializers.SerializerMethodField()
    goal_name = serializers.SerializerMethodField()
    fx_rate_is_locked = serializers.SerializerMethodField()
    cop_equivalent = serializers.SerializerMethodField()

    class Meta:
        model = Transaction
        fields = [
            "id",
            "date",
            "transaction_type",
            "from_account",
            "from_account_name",
            "to_account",
            "to_account_name",
            "category",
            "description",
            "amount",
            "currency",
            "goal",
            "goal_name",
            "fx_rate",
            "fx_rate_is_locked",
            "cop_equivalent",
            "transfer_id",
            "created_at",
            "updated_at",
        ]

    def get_from_account_name(self, obj: Transaction) -> str | None:
        return obj.from_account.name if obj.from_account_id and obj.from_account else None

    def get_to_account_name(self, obj: Transaction) -> str | None:
        return obj.to_account.name if obj.to_account_id and obj.to_account else None

    def get_goal_name(self, obj: Transaction) -> str | None:
        return obj.goal.name if obj.goal_id and obj.goal else None

    def get_fx_rate_is_locked(self, obj: Transaction) -> bool:
        return obj.fx_rate is not None

    def get_cop_equivalent(self, obj: Transaction) -> str:
        ref_rate: Decimal = self.context.get("reference_rate", ZERO)
        return str(resolve_cop_equivalent(obj, ref_rate))


class TransactionWriteSerializer(serializers.Serializer):
    date = serializers.DateField()
    transaction_type = serializers.ChoiceField(choices=TransactionType.choices)
    from_account = serializers.PrimaryKeyRelatedField(
        queryset=Account.objects.all(),
        required=False,
        allow_null=True,
    )
    to_account = serializers.PrimaryKeyRelatedField(
        queryset=Account.objects.all(),
        required=False,
        allow_null=True,
    )
    category = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    description = serializers.CharField(
        max_length=255, required=False, allow_blank=True, default=""
    )
    amount = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        coerce_to_string=True,
    )
    currency = serializers.ChoiceField(choices=Currency.choices)
    goal = serializers.PrimaryKeyRelatedField(
        queryset=Goal.objects.all(),
        required=False,
        allow_null=True,
    )
    fx_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        min_value=Decimal("0.000001"),
        required=False,
        allow_null=True,
        coerce_to_string=True,
    )
    transfer_id = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


class FxTransferCreateSerializer(serializers.Serializer):
    date = serializers.DateField()
    from_account = serializers.PrimaryKeyRelatedField(queryset=Account.objects.all())
    to_account = serializers.PrimaryKeyRelatedField(queryset=Account.objects.all())
    from_amount = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        coerce_to_string=True,
    )
    to_amount = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        coerce_to_string=True,
    )
    fx_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        min_value=Decimal("0.000001"),
        coerce_to_string=True,
    )
    description = serializers.CharField(
        max_length=255, required=False, allow_blank=True, default=""
    )
    goal = serializers.PrimaryKeyRelatedField(
        queryset=Goal.objects.all(),
        required=False,
        allow_null=True,
    )
    transfer_id = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


class GoalMetricsSerializer(serializers.Serializer):
    id = serializers.IntegerField(source="goal_id")
    name = serializers.CharField()
    currency = serializers.CharField()
    deadline = serializers.DateField()
    target_amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    reserved = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    spent = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    progress = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    remaining = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    progress_pct = serializers.DecimalField(max_digits=8, decimal_places=1, coerce_to_string=True)
    req_monthly = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    target_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    remaining_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    icon = serializers.CharField(allow_blank=True, default="")
    color = serializers.CharField(allow_blank=True, default="")


class GoalWriteSerializer(serializers.ModelSerializer):
    target_amount = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        coerce_to_string=True,
    )
    currency = serializers.ChoiceField(choices=Currency.choices)
    icon = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    color = serializers.CharField(max_length=24, required=False, allow_blank=True, default="")

    class Meta:
        model = Goal
        fields = ["id", "name", "target_amount", "currency", "deadline", "icon", "color"]
        read_only_fields = ["id"]

    def validate_icon(self, value: str) -> str:
        normalized = value.strip().lower()
        if normalized and normalized not in GOAL_ICON_SLUGS:
            raise serializers.ValidationError(f"Unsupported goal icon '{value}'.")
        return normalized

    def validate_color(self, value: str) -> str:
        normalized = value.strip().lower()
        if normalized and normalized not in GOAL_COLOR_SLUGS:
            raise serializers.ValidationError(f"Unsupported goal color '{value}'.")
        return normalized


class IntegrityCheckSerializer(serializers.Serializer):
    code = serializers.CharField()
    label = serializers.CharField()
    passed = serializers.BooleanField()
    issue_count = serializers.IntegerField()
    details = serializers.ListField(child=serializers.CharField())


class HealthReportSerializer(serializers.Serializer):
    status = serializers.CharField()
    checks = IntegrityCheckSerializer(many=True)
    expense_category_reconciliation_ok = serializers.BooleanField()
    income_category_reconciliation_ok = serializers.BooleanField()
    missing_fx_usd_count = serializers.IntegerField()


class CategoryBreakdownRowSerializer(serializers.Serializer):
    category = serializers.CharField()
    amount_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    pct = serializers.DecimalField(max_digits=8, decimal_places=2, coerce_to_string=True)
    cap_limit_cop = serializers.DecimalField(
        max_digits=18, decimal_places=2, allow_null=True, required=False, coerce_to_string=True
    )
    cap_pct = serializers.DecimalField(
        max_digits=10, decimal_places=1, allow_null=True, required=False, coerce_to_string=True
    )
    cap_remaining_cop = serializers.DecimalField(
        max_digits=24, decimal_places=2, allow_null=True, required=False, coerce_to_string=True
    )
    cap_status = serializers.CharField(allow_null=True, required=False)


class CashRealitySerializer(serializers.Serializer):
    available_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    active_goals_reserved_cop = serializers.DecimalField(
        max_digits=24, decimal_places=2, coerce_to_string=True
    )
    upcoming_scheduled_expenses_cop = serializers.DecimalField(
        max_digits=24, decimal_places=2, coerce_to_string=True
    )
    upcoming_scheduled_count = serializers.IntegerField()
    uncommitted_cop = serializers.DecimalField(
        max_digits=24, decimal_places=2, coerce_to_string=True
    )
    active_goals_monthly_pace_cop = serializers.DecimalField(
        max_digits=24, decimal_places=2, coerce_to_string=True
    )


class CategoryCapSerializer(serializers.ModelSerializer):
    monthly_limit_cop = serializers.DecimalField(
        max_digits=18, decimal_places=2, coerce_to_string=True
    )

    class Meta:
        model = CategoryCap
        fields = ["id", "category", "monthly_limit_cop", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]


class CategoryCapWriteSerializer(serializers.Serializer):
    category = serializers.CharField(max_length=120, trim_whitespace=True)
    monthly_limit_cop = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        coerce_to_string=True,
    )

    def validate_category(self, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise serializers.ValidationError("Category name cannot be blank.")
        canonical_by_lower = {c.lower(): c for c in get_defined_expense_categories()}
        canonical = canonical_by_lower.get(trimmed.lower())
        if canonical is None:
            raise serializers.ValidationError("Category must be an existing Expense category.")
        return canonical


class MonthlyNetWorthPointSerializer(serializers.Serializer):
    year = serializers.IntegerField()
    month = serializers.IntegerField()
    label = serializers.CharField()
    month_end = serializers.DateField()
    cop_total = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    usd_total = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    net_worth_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)


class MonthlyOverviewRowSerializer(serializers.Serializer):
    year = serializers.IntegerField()
    month = serializers.IntegerField()
    label = serializers.CharField()
    period_start = serializers.DateField()
    period_end = serializers.DateField()
    income_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    expenses_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)


class PeriodCashFlowSerializer(serializers.Serializer):
    start_date = serializers.DateField(allow_null=True)
    end_date = serializers.DateField(allow_null=True)
    income_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    expenses_cop = serializers.DecimalField(max_digits=24, decimal_places=2, coerce_to_string=True)
    period_savings_cop = serializers.DecimalField(
        max_digits=24, decimal_places=2, coerce_to_string=True
    )
    savings_rate_pct = serializers.DecimalField(
        max_digits=8, decimal_places=2, coerce_to_string=True
    )
    saved_share_pct = serializers.DecimalField(
        max_digits=8, decimal_places=2, coerce_to_string=True
    )
    spent_share_pct = serializers.DecimalField(
        max_digits=8, decimal_places=2, coerce_to_string=True
    )
    transaction_count = serializers.IntegerField()


class FinanceSettingsSerializer(serializers.ModelSerializer):
    net_worth_floor_cop = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=ZERO,
        coerce_to_string=True,
    )

    class Meta:
        model = FinanceSettings
        fields = ["net_worth_floor_cop", "updated_at"]
        read_only_fields = ["updated_at"]


class ScheduledTransactionReadSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=18, decimal_places=2, coerce_to_string=True)
    fx_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        allow_null=True,
        coerce_to_string=True,
    )
    from_account_name = serializers.SerializerMethodField()
    to_account_name = serializers.SerializerMethodField()
    goal_name = serializers.SerializerMethodField()

    class Meta:
        model = ScheduledTransaction
        fields = [
            "id",
            "name",
            "transaction_type",
            "from_account",
            "from_account_name",
            "to_account",
            "to_account_name",
            "category",
            "goal",
            "goal_name",
            "description",
            "amount",
            "currency",
            "fx_rate",
            "frequency",
            "day_of_month",
            "second_day_of_month",
            "start_date",
            "next_run_date",
            "end_date",
            "posting_mode",
            "is_active",
            "created_at",
            "updated_at",
        ]

    def get_from_account_name(self, obj: ScheduledTransaction) -> str | None:
        return obj.from_account.name if obj.from_account_id and obj.from_account else None

    def get_to_account_name(self, obj: ScheduledTransaction) -> str | None:
        return obj.to_account.name if obj.to_account_id and obj.to_account else None

    def get_goal_name(self, obj: ScheduledTransaction) -> str | None:
        return obj.goal.name if obj.goal_id and obj.goal else None


class ScheduledTransactionWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    transaction_type = serializers.ChoiceField(choices=ScheduledTransactionType.choices)
    from_account = serializers.PrimaryKeyRelatedField(
        queryset=Account.objects.all(),
        required=False,
        allow_null=True,
    )
    to_account = serializers.PrimaryKeyRelatedField(
        queryset=Account.objects.all(),
        required=False,
        allow_null=True,
    )
    category = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    goal = serializers.PrimaryKeyRelatedField(
        queryset=Goal.objects.all(),
        required=False,
        allow_null=True,
    )
    description = serializers.CharField(
        max_length=255, required=False, allow_blank=True, default=""
    )
    amount = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        coerce_to_string=True,
    )
    currency = serializers.ChoiceField(choices=Currency.choices)
    fx_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        min_value=Decimal("0.000001"),
        required=False,
        allow_null=True,
        coerce_to_string=True,
    )
    frequency = serializers.ChoiceField(choices=ScheduledFrequency.choices)
    day_of_month = serializers.IntegerField(
        min_value=1, max_value=31, required=False, allow_null=True
    )
    second_day_of_month = serializers.IntegerField(
        min_value=1, max_value=31, required=False, allow_null=True
    )
    start_date = serializers.DateField()
    end_date = serializers.DateField(required=False, allow_null=True)
    posting_mode = serializers.ChoiceField(
        choices=ScheduledPostingMode.choices,
        required=False,
        default=ScheduledPostingMode.CONFIRM,
    )
    is_active = serializers.BooleanField(required=False, default=True)


class ScheduledOccurrenceReadSerializer(serializers.ModelSerializer):
    rule_id = serializers.IntegerField(source="rule.id", read_only=True)
    rule_name = serializers.CharField(source="rule.name", read_only=True)
    transaction_type = serializers.CharField(source="rule.transaction_type", read_only=True)
    from_account = serializers.IntegerField(source="rule.from_account_id", read_only=True)
    from_account_name = serializers.SerializerMethodField()
    to_account = serializers.IntegerField(source="rule.to_account_id", read_only=True)
    to_account_name = serializers.SerializerMethodField()
    category = serializers.CharField(source="rule.category", read_only=True)
    goal = serializers.IntegerField(source="rule.goal_id", read_only=True)
    goal_name = serializers.SerializerMethodField()
    description = serializers.SerializerMethodField()
    amount = serializers.DecimalField(
        source="rule.amount", max_digits=18, decimal_places=2, coerce_to_string=True, read_only=True
    )
    currency = serializers.CharField(source="rule.currency", read_only=True)
    fx_rate = serializers.DecimalField(
        source="rule.fx_rate",
        max_digits=18,
        decimal_places=6,
        allow_null=True,
        coerce_to_string=True,
        read_only=True,
    )
    frequency = serializers.CharField(source="rule.frequency", read_only=True)

    class Meta:
        model = ScheduledOccurrence
        fields = [
            "id",
            "rule_id",
            "rule_name",
            "scheduled_date",
            "status",
            "transaction",
            "resolved_at",
            "transaction_type",
            "from_account",
            "from_account_name",
            "to_account",
            "to_account_name",
            "category",
            "goal",
            "goal_name",
            "description",
            "amount",
            "currency",
            "fx_rate",
            "frequency",
        ]

    def get_from_account_name(self, obj: ScheduledOccurrence) -> str | None:
        return (
            obj.rule.from_account.name
            if obj.rule.from_account_id and obj.rule.from_account
            else None
        )

    def get_to_account_name(self, obj: ScheduledOccurrence) -> str | None:
        return obj.rule.to_account.name if obj.rule.to_account_id and obj.rule.to_account else None

    def get_goal_name(self, obj: ScheduledOccurrence) -> str | None:
        return obj.rule.goal.name if obj.rule.goal_id and obj.rule.goal else None

    def get_description(self, obj: ScheduledOccurrence) -> str:
        return (obj.rule.description or "").strip() or obj.rule.name


class ScheduledOccurrenceConfirmSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=18,
        decimal_places=2,
        min_value=Decimal("0.01"),
        required=False,
        allow_null=True,
        coerce_to_string=True,
    )
    date = serializers.DateField(required=False, allow_null=True)
    fx_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=6,
        min_value=Decimal("0.000001"),
        required=False,
        allow_null=True,
        coerce_to_string=True,
    )
    description = serializers.CharField(
        max_length=255,
        required=False,
        allow_blank=True,
        allow_null=True,
    )
