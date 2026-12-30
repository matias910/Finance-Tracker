from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction as db_transaction
from django.db.models import ProtectedError, Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import status
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.pagination import LimitOffsetPagination
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from finance.api.serializers import (
    AccountSerializer,
    AccountWriteSerializer,
    CashRealitySerializer,
    CategoryBreakdownRowSerializer,
    CategoryCapSerializer,
    CategoryCapWriteSerializer,
    ChangePasswordSerializer,
    FinanceSettingsSerializer,
    FxOverrideInputSerializer,
    FxRateSnapshotSerializer,
    FxTransferCreateSerializer,
    GoalMetricsSerializer,
    GoalWriteSerializer,
    HealthReportSerializer,
    LoginSerializer,
    MonthlyNetWorthPointSerializer,
    MonthlyOverviewRowSerializer,
    PeriodCashFlowSerializer,
    ScheduledOccurrenceConfirmSerializer,
    ScheduledOccurrenceReadSerializer,
    ScheduledTransactionReadSerializer,
    ScheduledTransactionWriteSerializer,
    TransactionReadSerializer,
    TransactionWriteSerializer,
    UserSerializer,
)
from finance.api.throttling import LoginRateThrottle
from finance.models import (
    Account,
    CategoryCap,
    Currency,
    FinanceSettings,
    Goal,
    ScheduledOccurrence,
    ScheduledOccurrenceStatus,
    ScheduledTransaction,
    Transaction,
    TransactionType,
)
from finance.services.dashboard import build_dashboard_report, get_defined_expense_categories
from finance.services.export import build_export_csv_zip, build_export_payload
from finance.services.fx import (
    FxRateUnavailableError,
    clear_manual_fx_override,
    create_fx_transfer_pair,
    create_transaction,
    refresh_live_fx_rate,
    resolve_live_fx_rate,
    set_manual_fx_override,
    update_transaction,
)
from finance.services.goals import compute_goal_metrics
from finance.services.integrity import run_integrity_checks
from finance.services.ledger import compute_account_balances, compute_daily_summaries
from finance.services.money import ZERO
from finance.services.scheduled import (
    OccurrenceAlreadyResolvedError,
    confirm_scheduled_occurrence,
    create_scheduled_rule,
    get_pending_scheduled_count,
    materialize_due_scheduled,
    skip_scheduled_occurrence,
    update_scheduled_rule,
)
from finance.services.sheets_webhook import (
    is_sheets_webhook_configured,
    notify_sheets_deleted_transactions,
    notify_sheets_new_transactions,
    notify_sheets_updated_transactions,
    send_sheets_test_ping,
    serialize_transaction_row,
)
from finance.services.sync import get_sync_version
from finance.services.ui_import import UiImportError, import_uploaded_file


def _parse_iso_date(raw: str | None, field_name: str) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError as exc:
        raise ValueError(f"Invalid ISO date for {field_name}: expected YYYY-MM-DD.") from exc


def _django_validation_response(exc: DjangoValidationError) -> Response:
    if hasattr(exc, "message_dict"):
        return Response(exc.message_dict, status=status.HTTP_400_BAD_REQUEST)
    return Response({"detail": exc.messages}, status=status.HTTP_400_BAD_REQUEST)


# ---------------------------------------------------------------------------
# Authentication (Single-user Django session auth; no public signup)
# ---------------------------------------------------------------------------


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfBootstrapView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request: Request) -> Response:
        return Response({"detail": "CSRF cookie set."})


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = authenticate(
            request,
            username=serializer.validated_data["username"],
            password=serializer.validated_data["password"],
        )
        if user is None or not user.is_active:
            return Response(
                {"detail": "Invalid credentials."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        login(request, user)
        return Response(
            UserSerializer(
                {
                    "authenticated": True,
                    "username": user.username,
                    "email": user.email,
                }
            ).data
        )


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        logout(request)
        return Response({"detail": "Logged out."})


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response(
            UserSerializer(
                {
                    "authenticated": True,
                    "username": request.user.username,
                    "email": request.user.email,
                }
            ).data
        )


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = request.user
        current_password = serializer.validated_data["current_password"]
        new_password = serializer.validated_data["new_password"]

        if not user.check_password(current_password):
            return Response(
                {"current_password": ["Current password is incorrect."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as exc:
            return Response(
                {"new_password": list(exc.messages)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(new_password)
        user.save(update_fields=["password"])
        update_session_auth_hash(request, user)
        return Response({"detail": "Password updated successfully."})


# ---------------------------------------------------------------------------
# Live USD/COP FX
# ---------------------------------------------------------------------------


class FxCurrentView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        try:
            snapshot = resolve_live_fx_rate()
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(FxRateSnapshotSerializer(snapshot).data)


class FxRefreshView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        try:
            snapshot = refresh_live_fx_rate()
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(FxRateSnapshotSerializer(snapshot).data)


class FxOverrideView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request) -> Response:
        serializer = FxOverrideInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            snapshot = set_manual_fx_override(serializer.validated_data["rate"])
        except DjangoValidationError as exc:
            return _django_validation_response(exc)
        return Response(FxRateSnapshotSerializer(snapshot).data)

    def delete(self, request: Request) -> Response:
        try:
            snapshot = clear_manual_fx_override()
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(FxRateSnapshotSerializer(snapshot).data)


# ---------------------------------------------------------------------------
# Accounts
# ---------------------------------------------------------------------------


class AccountListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        balances = compute_account_balances()
        accounts = Account.objects.all()
        serializer = AccountSerializer(accounts, many=True, context={"balances": balances})
        return Response(serializer.data)

    def post(self, request: Request) -> Response:
        serializer = AccountWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        account = serializer.save()
        balances = compute_account_balances()
        return Response(
            AccountSerializer(account, context={"balances": balances}).data,
            status=status.HTTP_201_CREATED,
        )


class AccountDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, pk: int) -> Response:
        account = get_object_or_404(Account, pk=pk)
        balances = compute_account_balances()
        return Response(AccountSerializer(account, context={"balances": balances}).data)

    def patch(self, request: Request, pk: int) -> Response:
        account = get_object_or_404(Account, pk=pk)
        serializer = AccountWriteSerializer(account, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        account = serializer.save()
        balances = compute_account_balances()
        return Response(AccountSerializer(account, context={"balances": balances}).data)

    def delete(self, request: Request, pk: int) -> Response:
        account = get_object_or_404(Account, pk=pk)
        try:
            account.delete()
        except ProtectedError:
            return Response(
                {
                    "detail": (
                        "Cannot delete an account referenced by existing transactions "
                        "or scheduled rules."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Transactions & Linked FX Transfers
# ---------------------------------------------------------------------------


class TransactionPagination(LimitOffsetPagination):
    default_limit = 50
    max_limit = 200


class TransactionListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        materialize_due_scheduled()
        qs = Transaction.objects.select_related("from_account", "to_account", "goal").order_by(
            "-date", "-id"
        )

        try:
            date_from = _parse_iso_date(request.query_params.get("date_from"), "date_from")
            date_to = _parse_iso_date(request.query_params.get("date_to"), "date_to")
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if date_from is not None:
            qs = qs.filter(date__gte=date_from)
        if date_to is not None:
            qs = qs.filter(date__lte=date_to)

        txn_type = request.query_params.get("transaction_type")
        if txn_type:
            qs = qs.filter(transaction_type=txn_type)

        account_id = request.query_params.get("account_id")
        if account_id:
            qs = qs.filter(Q(from_account_id=account_id) | Q(to_account_id=account_id))

        currency = request.query_params.get("currency")
        if currency:
            qs = qs.filter(currency=currency)

        category = request.query_params.get("category")
        if category:
            qs = qs.filter(category=category)

        goal_id = request.query_params.get("goal_id")
        if goal_id:
            qs = qs.filter(goal_id=goal_id)

        transfer_id = request.query_params.get("transfer_id")
        if transfer_id:
            qs = qs.filter(transfer_id=transfer_id)

        missing_fx = request.query_params.get("missing_fx")
        if missing_fx is not None:
            flag = missing_fx.strip().lower()
            if flag == "true":
                qs = qs.filter(currency=Currency.USD, fx_rate__isnull=True)
            elif flag == "false":
                qs = qs.exclude(currency=Currency.USD, fx_rate__isnull=True)

        search = request.query_params.get("search")
        if search:
            qs = qs.filter(Q(description__icontains=search) | Q(category__icontains=search))

        paginator = TransactionPagination()
        page = paginator.paginate_queryset(qs, request, view=self)

        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            ref_rate = ZERO

        serializer = TransactionReadSerializer(
            page,
            many=True,
            context={"reference_rate": ref_rate},
        )
        response = paginator.get_paginated_response(serializer.data)
        page_dates = {txn.date for txn in page} if page else set()
        response.data["daily_summaries"] = compute_daily_summaries(qs, page_dates)
        return response

    def post(self, request: Request) -> Response:
        serializer = TransactionWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        fx_rate: Decimal | None = data.get("fx_rate")
        if data["currency"] == Currency.USD and fx_rate is None:
            try:
                fx_rate = resolve_live_fx_rate().rate
            except FxRateUnavailableError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        try:
            txn = create_transaction(
                txn_date=data["date"],
                transaction_type=data["transaction_type"],
                from_account=data.get("from_account"),
                to_account=data.get("to_account"),
                category=data.get("category", ""),
                description=data.get("description", ""),
                amount=data["amount"],
                currency=data["currency"],
                goal=data.get("goal"),
                fx_rate=fx_rate,
                transfer_id=data.get("transfer_id", ""),
                auto_lock_fx=False,
                validate_domain=True,
            )
        except DjangoValidationError as exc:
            return _django_validation_response(exc)

        notify_sheets_new_transactions([txn])

        ref_rate = fx_rate if fx_rate is not None else ZERO
        if ref_rate == ZERO:
            try:
                ref_rate = resolve_live_fx_rate().rate
            except FxRateUnavailableError:
                ref_rate = ZERO

        return Response(
            TransactionReadSerializer(txn, context={"reference_rate": ref_rate}).data,
            status=status.HTTP_201_CREATED,
        )


class TransactionDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, pk: int) -> Response:
        txn = get_object_or_404(
            Transaction.objects.select_related("from_account", "to_account", "goal"),
            pk=pk,
        )
        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            ref_rate = ZERO
        return Response(TransactionReadSerializer(txn, context={"reference_rate": ref_rate}).data)

    def patch(self, request: Request, pk: int) -> Response:
        txn = get_object_or_404(
            Transaction.objects.select_related("from_account", "to_account", "goal"),
            pk=pk,
        )
        serializer = TransactionWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        prev_snapshot = serialize_transaction_row(txn)
        try:
            txn = update_transaction(txn, serializer.validated_data)
        except DjangoValidationError as exc:
            return _django_validation_response(exc)

        notify_sheets_updated_transactions([txn], [prev_snapshot])

        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            ref_rate = ZERO
        return Response(TransactionReadSerializer(txn, context={"reference_rate": ref_rate}).data)

    def delete(self, request: Request, pk: int) -> Response:
        txn = get_object_or_404(
            Transaction.objects.select_related("from_account", "to_account", "goal"),
            pk=pk,
        )
        delete_linked = request.query_params.get("delete_linked", "").strip().lower() == "true"
        with db_transaction.atomic():
            if delete_linked and txn.transfer_id:
                linked_txns = list(
                    Transaction.objects.select_related("from_account", "to_account", "goal")
                    .filter(transfer_id=txn.transfer_id)
                    .order_by("id")
                )
                snapshots = [serialize_transaction_row(item) for item in linked_txns]
                Transaction.objects.filter(transfer_id=txn.transfer_id).delete()
            else:
                snapshots = [serialize_transaction_row(txn)]
                txn.delete()
            notify_sheets_deleted_transactions(snapshots)
        return Response(status=status.HTTP_204_NO_CONTENT)


class FxTransferCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = FxTransferCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            outgoing, incoming = create_fx_transfer_pair(
                txn_date=data["date"],
                from_account=data["from_account"],
                to_account=data["to_account"],
                from_amount=data["from_amount"],
                to_amount=data["to_amount"],
                fx_rate=data["fx_rate"],
                description=data.get("description", ""),
                goal=data.get("goal"),
                transfer_id=data.get("transfer_id", ""),
            )
        except DjangoValidationError as exc:
            return _django_validation_response(exc)

        notify_sheets_new_transactions([outgoing, incoming])

        ctx = {"reference_rate": data["fx_rate"]}
        return Response(
            {
                "transfer_id": outgoing.transfer_id,
                "outgoing": TransactionReadSerializer(outgoing, context=ctx).data,
                "incoming": TransactionReadSerializer(incoming, context=ctx).data,
            },
            status=status.HTTP_201_CREATED,
        )


class TransactionCategoriesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        expense_cats = get_defined_expense_categories()
        income_cats = sorted(
            set(
                Transaction.objects.filter(transaction_type=TransactionType.INCOME)
                .exclude(category="")
                .values_list("category", flat=True)
            )
        )
        return Response({"expense": expense_cats, "income": income_cats})


# ---------------------------------------------------------------------------
# Goals
# ---------------------------------------------------------------------------


class GoalListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        try:
            as_of = _parse_iso_date(request.query_params.get("as_of_date"), "as_of_date")
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        metrics = compute_goal_metrics(reference_rate=ref_rate, as_of_date=as_of)
        return Response(GoalMetricsSerializer(metrics, many=True).data)

    def post(self, request: Request) -> Response:
        serializer = GoalWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        goal = serializer.save()

        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            ref_rate = ZERO

        metrics = [
            m for m in compute_goal_metrics(reference_rate=ref_rate) if m.goal_id == goal.id
        ][0]
        return Response(GoalMetricsSerializer(metrics).data, status=status.HTTP_201_CREATED)


class GoalDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, pk: int) -> Response:
        goal = get_object_or_404(Goal, pk=pk)
        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        metrics = [
            m for m in compute_goal_metrics(reference_rate=ref_rate) if m.goal_id == goal.id
        ][0]
        return Response(GoalMetricsSerializer(metrics).data)

    def patch(self, request: Request, pk: int) -> Response:
        goal = get_object_or_404(Goal, pk=pk)
        serializer = GoalWriteSerializer(goal, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        goal = serializer.save()

        try:
            ref_rate = resolve_live_fx_rate().rate
        except FxRateUnavailableError:
            ref_rate = ZERO

        metrics = [
            m for m in compute_goal_metrics(reference_rate=ref_rate) if m.goal_id == goal.id
        ][0]
        return Response(GoalMetricsSerializer(metrics).data)

    def delete(self, request: Request, pk: int) -> Response:
        goal = get_object_or_404(Goal, pk=pk)
        try:
            goal.delete()
        except ProtectedError:
            return Response(
                {"detail": "Cannot delete a goal referenced by existing transactions."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Dashboard (3x3 Layout) & Health / Integrity & Settings
# ---------------------------------------------------------------------------


class DashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        materialize_due_scheduled()
        period = request.query_params.get("period", "this_month")
        overview_granularity = request.query_params.get("overview_granularity", "monthly")
        try:
            custom_start = _parse_iso_date(request.query_params.get("start_date"), "start_date")
            custom_end = _parse_iso_date(request.query_params.get("end_date"), "end_date")
            as_of = _parse_iso_date(request.query_params.get("as_of_date"), "as_of_date")
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            fx_snapshot = resolve_live_fx_rate()
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        try:
            report = build_dashboard_report(
                fx_snapshot=fx_snapshot,
                period_preset=period,
                as_of_date=as_of,
                custom_start=custom_start,
                custom_end=custom_end,
                overview_granularity=overview_granularity,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        pos = report.current_position
        return Response(
            {
                "period": {
                    "preset": report.period_preset,
                    "start_date": report.start_date.isoformat() if report.start_date else None,
                    "end_date": report.end_date.isoformat() if report.end_date else None,
                },
                "fx": FxRateSnapshotSerializer(report.fx).data,
                "health": {
                    "status": report.health_status,
                    "failing_check_count": report.failing_check_count,
                    "missing_fx_usd_count": report.missing_fx_usd_count,
                },
                "current_position": {
                    "cop_total": str(pos.cop_total),
                    "usd_total": str(pos.usd_total),
                    "usd_value_cop": str(pos.usd_value_cop),
                    "net_worth_cop": str(pos.net_worth_cop),
                    "cop_share_pct": str(report.cop_share_pct),
                    "usd_share_pct": str(report.usd_share_pct),
                    "available_cop": str(pos.available_cop),
                    "net_worth_floor_cop": str(pos.net_worth_floor_cop),
                    "buffer_cop": str(pos.buffer_cop),
                    "floor_status": pos.floor_status,
                    "reference_rate": str(pos.reference_rate),
                },
                "cash_reality": CashRealitySerializer(report.cash_reality).data,
                "spending_by_category": CategoryBreakdownRowSerializer(
                    report.spending_by_category, many=True
                ).data,
                "income_by_category": CategoryBreakdownRowSerializer(
                    report.income_by_category, many=True
                ).data,
                "net_worth_evolution": MonthlyNetWorthPointSerializer(
                    report.net_worth_evolution, many=True
                ).data,
                "overview_granularity": report.overview_granularity,
                "monthly_overview": MonthlyOverviewRowSerializer(
                    report.monthly_overview, many=True
                ).data,
                "period_cash_flow": PeriodCashFlowSerializer(report.period_cash_flow).data,
                "active_goals": GoalMetricsSerializer(report.active_goals, many=True).data,
                "pending_scheduled_count": get_pending_scheduled_count(),
            }
        )


class HealthView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        try:
            fx_snapshot = resolve_live_fx_rate()
        except FxRateUnavailableError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        report = run_integrity_checks(reference_rate=fx_snapshot.rate)
        return Response(HealthReportSerializer(report).data)


class FinanceSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        settings_obj = FinanceSettings.get_solo()
        return Response(FinanceSettingsSerializer(settings_obj).data)

    def patch(self, request: Request) -> Response:
        settings_obj = FinanceSettings.get_solo()
        serializer = FinanceSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class _IgnoreFormatQueryNegotiation(DefaultContentNegotiation):
    """Allow ?format=csv|json query param on DataExportView without DRF renderer 404."""

    def select_renderer(self, request, renderers, format_suffix=None):
        return (renderers[0], renderers[0].media_type)


class DataExportView(APIView):
    permission_classes = [IsAuthenticated]
    content_negotiation_class = _IgnoreFormatQueryNegotiation

    def get(self, request: Request) -> HttpResponse | Response:
        export_format = (request.query_params.get("format") or "json").strip().lower()
        stamp = timezone.localdate().isoformat()

        if export_format == "json":
            payload = build_export_payload()
            body = json.dumps(payload, indent=2) + "\n"
            response = HttpResponse(body, content_type="application/json; charset=utf-8")
            response["Content-Disposition"] = (
                f'attachment; filename="finance-tracker-export-{stamp}.json"'
            )
            response["Cache-Control"] = "no-store"
            return response

        if export_format == "csv":
            zip_bytes = build_export_csv_zip()
            response = HttpResponse(zip_bytes, content_type="application/zip")
            response["Content-Disposition"] = (
                f'attachment; filename="finance-tracker-export-{stamp}.zip"'
            )
            response["Cache-Control"] = "no-store"
            return response

        return Response(
            {"detail": "Unsupported export format. Use 'json' or 'csv'."},
            status=status.HTTP_400_BAD_REQUEST,
        )


class SyncVersionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        materialize_due_scheduled()
        response = Response({"version": get_sync_version()})
        response["Cache-Control"] = "no-store"
        return response


# ---------------------------------------------------------------------------
# Scheduled & Recurring Transactions (V2 Milestone 7.1)
# ---------------------------------------------------------------------------


class ScheduledListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        materialize_due_scheduled()
        rules = ScheduledTransaction.objects.select_related(
            "from_account", "to_account", "goal"
        ).order_by("-is_active", "next_run_date", "id")
        pending = (
            ScheduledOccurrence.objects.select_related(
                "rule",
                "rule__from_account",
                "rule__to_account",
                "rule__goal",
            )
            .filter(status=ScheduledOccurrenceStatus.PENDING)
            .order_by("scheduled_date", "id")
        )
        pending_list = list(pending)
        return Response(
            {
                "rules": ScheduledTransactionReadSerializer(rules, many=True).data,
                "pending_occurrences": ScheduledOccurrenceReadSerializer(
                    pending_list, many=True
                ).data,
                "pending_count": len(pending_list),
            }
        )

    def post(self, request: Request) -> Response:
        serializer = ScheduledTransactionWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            rule = create_scheduled_rule(serializer.validated_data)
        except DjangoValidationError as exc:
            return _django_validation_response(exc)
        rule = ScheduledTransaction.objects.select_related(
            "from_account", "to_account", "goal"
        ).get(pk=rule.pk)
        return Response(
            ScheduledTransactionReadSerializer(rule).data,
            status=status.HTTP_201_CREATED,
        )


class ScheduledDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, pk: int) -> Response:
        rule = get_object_or_404(
            ScheduledTransaction.objects.select_related("from_account", "to_account", "goal"),
            pk=pk,
        )
        serializer = ScheduledTransactionWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            rule = update_scheduled_rule(rule, serializer.validated_data)
        except DjangoValidationError as exc:
            return _django_validation_response(exc)
        rule = ScheduledTransaction.objects.select_related(
            "from_account", "to_account", "goal"
        ).get(pk=rule.pk)
        return Response(ScheduledTransactionReadSerializer(rule).data)

    def delete(self, request: Request, pk: int) -> Response:
        rule = get_object_or_404(ScheduledTransaction, pk=pk)
        rule.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ScheduledOccurrenceConfirmView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, pk: int) -> Response:
        serializer = ScheduledOccurrenceConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            occ, txn = confirm_scheduled_occurrence(
                pk,
                amount=data.get("amount"),
                txn_date=data.get("date"),
                fx_rate=data.get("fx_rate"),
                description=data.get("description"),
            )
        except ScheduledOccurrence.DoesNotExist:
            return Response(
                {"detail": "Scheduled occurrence not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except OccurrenceAlreadyResolvedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
        except DjangoValidationError as exc:
            return _django_validation_response(exc)

        ref_rate = txn.fx_rate if txn.fx_rate is not None else ZERO
        if ref_rate == ZERO:
            try:
                ref_rate = resolve_live_fx_rate().rate
            except FxRateUnavailableError:
                ref_rate = ZERO

        return Response(
            {
                "occurrence": ScheduledOccurrenceReadSerializer(occ).data,
                "transaction": TransactionReadSerializer(
                    txn, context={"reference_rate": ref_rate}
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )


class ScheduledOccurrenceSkipView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, pk: int) -> Response:
        try:
            occ = skip_scheduled_occurrence(pk)
        except ScheduledOccurrence.DoesNotExist:
            return Response(
                {"detail": "Scheduled occurrence not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except OccurrenceAlreadyResolvedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)

        return Response(ScheduledOccurrenceReadSerializer(occ).data)


class DataImportView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request) -> Response:
        uploaded = request.FILES.get("file")
        if uploaded is None:
            return Response(
                {"detail": "Please attach a .json or .zip file."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_dry_run = request.query_params.get("dry_run")
        if raw_dry_run is None:
            raw_dry_run = request.data.get("dry_run", "true")
        dry_run = str(raw_dry_run).strip().lower() not in ("false", "0", "no")

        try:
            result = import_uploaded_file(
                filename=uploaded.name,
                raw_bytes=uploaded.read(),
                dry_run=dry_run,
            )
        except UiImportError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        rep = result.report
        return Response(
            {
                "dry_run": rep.dry_run,
                "detected_format": result.detected_format,
                "batch_id": rep.batch_id,
                "rows_read": rep.rows_read,
                "rows_accepted": rep.rows_accepted,
                "rows_rejected": rep.rows_rejected,
                "rows_skipped": rep.rows_skipped,
                "warning_count": rep.warning_count,
                "truncated_logs": result.truncated_logs,
                "issues": [
                    {
                        "source_file": entry.source_file,
                        "row_number": entry.row_number,
                        "status": entry.status,
                        "message": entry.message,
                    }
                    for entry in result.warnings_and_errors
                ],
            }
        )


class SheetsStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response({"configured": is_sheets_webhook_configured()})


class SheetsTestPingView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        result = send_sheets_test_ping()
        if not result["configured"]:
            return Response(result, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


# ---------------------------------------------------------------------------
# Optional Soft Category Caps (V2 Milestone 7.2)
# ---------------------------------------------------------------------------


class CategoryCapListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        caps = CategoryCap.objects.all().order_by("category", "id")
        return Response(CategoryCapSerializer(caps, many=True).data)

    def post(self, request: Request) -> Response:
        serializer = CategoryCapWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category = serializer.validated_data["category"]
        monthly_limit_cop = serializer.validated_data["monthly_limit_cop"]

        existing = CategoryCap.objects.filter(category__iexact=category).first()
        if existing is not None:
            existing.category = category
            existing.monthly_limit_cop = monthly_limit_cop
            try:
                existing.full_clean()
                existing.save(update_fields=["category", "monthly_limit_cop", "updated_at"])
            except DjangoValidationError as exc:
                return _django_validation_response(exc)
            return Response(CategoryCapSerializer(existing).data, status=status.HTTP_200_OK)

        cap = CategoryCap(category=category, monthly_limit_cop=monthly_limit_cop)
        try:
            cap.full_clean()
            cap.save()
        except DjangoValidationError as exc:
            return _django_validation_response(exc)
        return Response(CategoryCapSerializer(cap).data, status=status.HTTP_201_CREATED)


class CategoryCapDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, pk: int) -> Response:
        cap = get_object_or_404(CategoryCap, pk=pk)
        serializer = CategoryCapWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if "category" in data:
            new_category = data["category"]
            if (
                CategoryCap.objects.filter(category__iexact=new_category)
                .exclude(pk=cap.pk)
                .exists()
            ):
                return Response(
                    {"category": ["A cap for this category already exists."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            cap.category = new_category

        if "monthly_limit_cop" in data:
            cap.monthly_limit_cop = data["monthly_limit_cop"]

        try:
            cap.full_clean()
            cap.save()
        except DjangoValidationError as exc:
            return _django_validation_response(exc)
        return Response(CategoryCapSerializer(cap).data)

    def delete(self, request: Request, pk: int) -> Response:
        cap = get_object_or_404(CategoryCap, pk=pk)
        cap.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
