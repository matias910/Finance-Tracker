from __future__ import annotations

import json
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError

from finance.models import Account, FxRate, Goal, Transaction
from finance.services.integrity import run_integrity_checks


class Command(BaseCommand):
    help = (
        "Verify database row counts and run all 10 accounting integrity checks "
        "(no sensitive data logged)."
    )

    def handle(self, *args, **options) -> None:
        latest_fx = (
            FxRate.objects.filter(pair="USD/COP", is_active=True)
            .order_by("-is_manual_override", "-observed_at", "-id")
            .first()
        )
        ref_rate = latest_fx.rate if latest_fx is not None else Decimal("1")

        report = run_integrity_checks(reference_rate=ref_rate)
        failing_checks = [check.code for check in report.checks if not check.passed]

        summary = {
            "accounts": Account.objects.count(),
            "goals": Goal.objects.count(),
            "transactions": Transaction.objects.count(),
            "fx_rates": FxRate.objects.count(),
            "health_status": report.status,
            "failing_checks": failing_checks,
            "expense_category_reconciliation_ok": report.expense_category_reconciliation_ok,
            "income_category_reconciliation_ok": report.income_category_reconciliation_ok,
            "missing_fx_usd_count": report.missing_fx_usd_count,
        }
        self.stdout.write(json.dumps(summary))

        if report.status != "OK":
            raise CommandError(
                f"Integrity verification failed (status={report.status}, failing={failing_checks})."
            )
