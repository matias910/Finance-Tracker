from __future__ import annotations

from decimal import Decimal
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from finance.importers.csv_importer import import_workbook
from finance.models import ImportRowStatus


class Command(BaseCommand):
    help = "Import Finance Tracker Accounts, Goals, and Transactions CSV exports."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--source-dir",
            required=True,
            help="Directory containing Accounts.csv, Goals.csv, Transactions.csv.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Validate and report without persisting changes to PostgreSQL.",
        )
        parser.add_argument(
            "--reference-rate",
            default=None,
            help="Optional USD/COP reference rate override (exact decimal string).",
        )

    def handle(self, *args, **options) -> None:
        source_dir = Path(options["source_dir"])
        dry_run = bool(options["dry_run"])
        ref_rate = Decimal(options["reference_rate"]) if options["reference_rate"] else None

        try:
            report = import_workbook(source_dir, dry_run=dry_run, reference_rate=ref_rate)
        except FileNotFoundError as exc:
            raise CommandError(str(exc)) from exc

        mode = "DRY-RUN" if report.dry_run else "COMMITTED"
        self.stdout.write(
            f"[{mode}] source={report.source_name} read={report.rows_read} "
            f"accepted={report.rows_accepted} skipped={report.rows_skipped} "
            f"rejected={report.rows_rejected} warnings={report.warning_count}"
        )

        for entry in report.row_logs:
            if entry.status in (ImportRowStatus.REJECTED, ImportRowStatus.WARNING):
                self.stdout.write(
                    f"  [{entry.status.upper()}] {entry.source_file}:{entry.row_number} "
                    f"- {entry.message}"
                )

        if report.rows_rejected > 0:
            raise CommandError(f"Import finished with {report.rows_rejected} rejected row(s).")
