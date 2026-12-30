from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from finance.models import Account, Goal, Transaction
from finance.services.export import build_export_csv_zip, build_export_payload

User = get_user_model()
SYNTHETIC_DIR = Path(__file__).parent / "fixtures" / "synthetic"


@pytest.fixture
def owner_user(db):
    return User.objects.create_user(
        username="m6owner",
        email="owner@example.com",
        password="InitialStrongPassword!99",
    )


@pytest.fixture
def auth_client(owner_user):
    client = APIClient()
    client.force_login(owner_user)
    return client


@pytest.mark.django_db
class TestChangePasswordEndpoint:
    def test_requires_authentication(self):
        client = APIClient()
        resp = client.post(
            "/api/auth/change-password/",
            {
                "current_password": "a",
                "new_password": "NewStrongPassword!99",
                "confirm_password": "NewStrongPassword!99",
            },
            format="json",
        )
        assert resp.status_code in (401, 403)

    def test_rejects_wrong_current_password(self, auth_client):
        resp = auth_client.post(
            "/api/auth/change-password/",
            {
                "current_password": "WrongPassword!11",
                "new_password": "NewStrongPassword!99",
                "confirm_password": "NewStrongPassword!99",
            },
            format="json",
        )
        assert resp.status_code == 400
        assert "current_password" in resp.data

    def test_rejects_mismatched_confirmation(self, auth_client):
        resp = auth_client.post(
            "/api/auth/change-password/",
            {
                "current_password": "InitialStrongPassword!99",
                "new_password": "NewStrongPassword!99",
                "confirm_password": "DifferentPassword!99",
            },
            format="json",
        )
        assert resp.status_code == 400
        assert "confirm_password" in resp.data

    def test_rejects_weak_password(self, auth_client):
        resp = auth_client.post(
            "/api/auth/change-password/",
            {
                "current_password": "InitialStrongPassword!99",
                "new_password": "123",
                "confirm_password": "123",
            },
            format="json",
        )
        assert resp.status_code == 400
        assert "new_password" in resp.data

    def test_changes_password_and_preserves_session(self, auth_client, owner_user):
        resp = auth_client.post(
            "/api/auth/change-password/",
            {
                "current_password": "InitialStrongPassword!99",
                "new_password": "UpdatedStrongPassword!42",
                "confirm_password": "UpdatedStrongPassword!42",
            },
            format="json",
        )
        assert resp.status_code == 200

        # Session must remain authenticated after update_session_auth_hash
        me_resp = auth_client.get("/api/auth/me/")
        assert me_resp.status_code == 200
        assert me_resp.data["username"] == owner_user.username

        owner_user.refresh_from_db()
        assert owner_user.check_password("UpdatedStrongPassword!42")


@pytest.mark.django_db
class TestUiImportEndpoint:
    def _build_synthetic_workbook_zip(self) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for name in ("Accounts.csv", "Goals.csv", "Transactions.csv", "Dashboard.csv"):
                zf.write(SYNTHETIC_DIR / name, arcname=name)
        return buf.getvalue()

    def test_workbook_zip_dry_run_and_commit_idempotent(self, auth_client):
        zip_bytes = self._build_synthetic_workbook_zip()

        # 1. Dry-run rolls back cleanly
        upload = SimpleUploadedFile("workbook.zip", zip_bytes, content_type="application/zip")
        dry_resp = auth_client.post("/api/import/?dry_run=true", {"file": upload})
        assert dry_resp.status_code == 200
        assert dry_resp.data["dry_run"] is True
        assert dry_resp.data["detected_format"] == "google_sheets_csv_zip"
        assert dry_resp.data["rows_accepted"] > 0
        assert dry_resp.data["batch_id"] is None
        assert Account.objects.count() == 0
        assert Transaction.objects.count() == 0

        # 2. Commit persists records
        upload2 = SimpleUploadedFile("workbook.zip", zip_bytes, content_type="application/zip")
        commit_resp = auth_client.post("/api/import/?dry_run=false", {"file": upload2})
        assert commit_resp.status_code == 200
        assert commit_resp.data["dry_run"] is False
        assert commit_resp.data["batch_id"] is not None
        assert Account.objects.count() > 0
        assert Goal.objects.count() > 0
        assert Transaction.objects.count() > 0

        # 3. Re-import is idempotent (all existing rows skipped)
        upload3 = SimpleUploadedFile("workbook.zip", zip_bytes, content_type="application/zip")
        rerun_resp = auth_client.post("/api/import/?dry_run=false", {"file": upload3})
        assert rerun_resp.status_code == 200
        assert rerun_resp.data["rows_accepted"] == 0
        assert rerun_resp.data["rows_skipped"] > 0

    def test_json_and_csv_export_round_trip(self, auth_client):
        # Seed from synthetic workbook first, then export both JSON and CSV ZIP
        zip_bytes = self._build_synthetic_workbook_zip()
        auth_client.post(
            "/api/import/?dry_run=false",
            {"file": SimpleUploadedFile("wb.zip", zip_bytes, content_type="application/zip")},
        )
        orig_counts = (Account.objects.count(), Goal.objects.count(), Transaction.objects.count())
        json_bytes = json.dumps(build_export_payload()).encode("utf-8")
        export_zip_bytes = build_export_csv_zip()

        # Clear tables and restore via JSON backup (dry-run then commit)
        Transaction.objects.all().delete()
        Goal.objects.all().delete()
        Account.objects.all().delete()

        dry_json = auth_client.post(
            "/api/import/?dry_run=true",
            {
                "file": SimpleUploadedFile(
                    "backup.json", json_bytes, content_type="application/json"
                )
            },
        )
        assert dry_json.status_code == 200
        assert dry_json.data["detected_format"] == "finance_tracker_json"
        assert Account.objects.count() == 0

        commit_json = auth_client.post(
            "/api/import/?dry_run=false",
            {
                "file": SimpleUploadedFile(
                    "backup.json", json_bytes, content_type="application/json"
                )
            },
        )
        assert commit_json.status_code == 200
        assert (
            Account.objects.count(),
            Goal.objects.count(),
            Transaction.objects.count(),
        ) == orig_counts

        # Clear tables and restore via Finance Tracker CSV export ZIP
        Transaction.objects.all().delete()
        Goal.objects.all().delete()
        Account.objects.all().delete()

        commit_csv_zip = auth_client.post(
            "/api/import/?dry_run=false",
            {
                "file": SimpleUploadedFile(
                    "export.zip", export_zip_bytes, content_type="application/zip"
                )
            },
        )
        assert commit_csv_zip.status_code == 200
        assert commit_csv_zip.data["detected_format"] == "finance_tracker_csv_zip"
        assert (
            Account.objects.count(),
            Goal.objects.count(),
            Transaction.objects.count(),
        ) == orig_counts

    def test_rejects_zip_slip_and_invalid_file(self, auth_client):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("../evil.csv", "a,b\n1,2\n")
        resp = auth_client.post(
            "/api/import/?dry_run=true",
            {
                "file": SimpleUploadedFile(
                    "evil.zip", buf.getvalue(), content_type="application/zip"
                )
            },
        )
        assert resp.status_code == 400
        assert "unsafe" in resp.data["detail"].lower()

        bad = auth_client.post(
            "/api/import/?dry_run=true",
            {"file": SimpleUploadedFile("notes.txt", b"hello", content_type="text/plain")},
        )
        assert bad.status_code == 400


@pytest.mark.django_db
class TestSheetsIntegrationEndpoints:
    def test_status_and_test_when_unconfigured(self, auth_client, settings):
        settings.SHEETS_WEBHOOK_URL = ""
        settings.SHEETS_WEBHOOK_SECRET = ""

        status_resp = auth_client.get("/api/integrations/sheets-status/")
        assert status_resp.status_code == 200
        assert status_resp.data == {"configured": False}

        test_resp = auth_client.post("/api/integrations/sheets-test/")
        assert test_resp.status_code == 400
        assert test_resp.data["ok"] is False

    def test_ping_verifies_json_ok_true_and_never_exposes_secrets(self, auth_client, settings):
        secret_url = "https://script.google.com/macros/s/SECRET_DEPLOY_ID/exec"
        secret_tok = "super-secret-webhook-token-xyz"
        settings.SHEETS_WEBHOOK_URL = secret_url
        settings.SHEETS_WEBHOOK_SECRET = secret_tok

        status_resp = auth_client.get("/api/integrations/sheets-status/")
        assert status_resp.status_code == 200
        assert status_resp.data == {"configured": True}
        assert secret_url not in str(status_resp.content)
        assert secret_tok not in str(status_resp.content)

        class FakeResponse:
            def __init__(self, status: int, body: bytes):
                self.status = status
                self._body = body

            def read(self, _n: int = -1) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        # Case 1: HTTP 200 with {"ok": true, "appended": 0} -> ok=True
        with patch(
            "finance.services.sheets_webhook.urllib.request.urlopen",
            return_value=FakeResponse(200, b'{"ok": true, "appended": 0}'),
        ):
            ok_resp = auth_client.post("/api/integrations/sheets-test/")
        assert ok_resp.status_code == 200
        assert ok_resp.data["ok"] is True
        assert secret_url not in str(ok_resp.content)
        assert secret_tok not in str(ok_resp.content)

        # Case 2: HTTP 200 with {"ok": false, "error": "Unauthorized"} -> ok=False!
        with patch(
            "finance.services.sheets_webhook.urllib.request.urlopen",
            return_value=FakeResponse(200, b'{"ok": false, "error": "Unauthorized"}'),
        ):
            fail_resp = auth_client.post("/api/integrations/sheets-test/")
        assert fail_resp.status_code == 200
        assert fail_resp.data["ok"] is False
        assert secret_url not in str(fail_resp.content)
        assert secret_tok not in str(fail_resp.content)
