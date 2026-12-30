from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import date
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from finance.models import Currency, FxRate, FxRateSource, Goal
from finance.services.export import build_export_csv_zip, build_export_payload
from finance.services.sync import get_sync_version
from finance.services.ui_import import import_uploaded_file


@pytest.fixture
def authed_client():
    user_model = get_user_model()
    user = user_model.objects.create_user(username="goalowner", password="StrongPassword!123")
    FxRate.objects.create(
        pair="USD/COP",
        rate=Decimal("3600.000000"),
        observed_at=timezone.now(),
        source=FxRateSource.OPEN_ER_API,
        is_active=True,
    )
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.mark.django_db
def test_goal_icon_color_create_patch_validation_and_dashboard(authed_client):
    # Create with explicit icon and color
    create_resp = authed_client.post(
        "/api/goals/",
        {
            "name": "Europe Trip",
            "target_amount": "5000.00",
            "currency": "USD",
            "deadline": "2027-08-01",
            "icon": "plane",
            "color": "slate",
        },
        format="json",
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["icon"] == "plane"
    assert created["color"] == "slate"
    goal_id = created["id"]

    # Create without icon/color -> defaults to ""
    auto_resp = authed_client.post(
        "/api/goals/",
        {
            "name": "Emergency Buffer",
            "target_amount": "10000000.00",
            "currency": "COP",
            "deadline": "2027-12-31",
        },
        format="json",
    )
    assert auto_resp.status_code == 201
    assert auto_resp.json()["icon"] == ""
    assert auto_resp.json()["color"] == ""

    # Dashboard active_goals exposes icon & color
    dash_resp = authed_client.get("/api/dashboard/")
    assert dash_resp.status_code == 200
    active_goals = dash_resp.json()["active_goals"]
    by_name = {g["name"]: g for g in active_goals}
    assert by_name["Europe Trip"]["icon"] == "plane"
    assert by_name["Europe Trip"]["color"] == "slate"
    assert by_name["Emergency Buffer"]["icon"] == ""
    assert by_name["Emergency Buffer"]["color"] == ""

    # Patch icon/color bumps sync_version
    version_before = get_sync_version()
    patch_resp = authed_client.patch(
        f"/api/goals/{goal_id}/",
        {"icon": "luggage", "color": "terracotta"},
        format="json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["icon"] == "luggage"
    assert patch_resp.json()["color"] == "terracotta"
    assert get_sync_version() > version_before

    # Reset back to auto ("")
    reset_resp = authed_client.patch(
        f"/api/goals/{goal_id}/",
        {"icon": "", "color": ""},
        format="json",
    )
    assert reset_resp.status_code == 200
    assert reset_resp.json()["icon"] == ""
    assert reset_resp.json()["color"] == ""

    # Invalid slugs rejected with 400
    bad_icon = authed_client.patch(
        f"/api/goals/{goal_id}/",
        {"icon": "<script>alert(1)</script>"},
        format="json",
    )
    assert bad_icon.status_code == 400
    assert "icon" in bad_icon.json()

    bad_color = authed_client.patch(
        f"/api/goals/{goal_id}/",
        {"color": "neon-pink"},
        format="json",
    )
    assert bad_color.status_code == 400
    assert "color" in bad_color.json()


@pytest.mark.django_db
def test_goal_icon_color_export_import_round_trip_and_legacy_compat():
    Goal.objects.create(
        name="Camera Kit",
        target_amount=Decimal("2000.00"),
        currency=Currency.USD,
        deadline=date(2027, 9, 15),
        icon="camera",
        color="graphite",
    )

    payload = build_export_payload()
    assert payload["goals"][0]["icon"] == "camera"
    assert payload["goals"][0]["color"] == "graphite"

    # CSV ZIP contains icon & color columns
    zip_bytes = build_export_csv_zip()
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        goal_rows = list(csv.DictReader(io.StringIO(zf.read("goals.csv").decode("utf-8"))))
    assert goal_rows[0]["icon"] == "camera"
    assert goal_rows[0]["color"] == "graphite"

    # Clear and re-import JSON backup -> icon & color restored
    Goal.objects.all().delete()
    raw_json = json.dumps(payload).encode("utf-8")
    result = import_uploaded_file(filename="backup.json", raw_bytes=raw_json, dry_run=False)
    assert result.report.rows_rejected == 0
    restored = Goal.objects.get(name="Camera Kit")
    assert restored.icon == "camera"
    assert restored.color == "graphite"

    # Legacy JSON without icon/color keys imports cleanly with "" defaults
    legacy_payload = {
        "accounts": [],
        "goals": [
            {
                "name": "Legacy Goal",
                "target_amount": "1500000.00",
                "currency": "COP",
                "deadline": "2028-01-01",
            }
        ],
        "transactions": [],
    }
    legacy_result = import_uploaded_file(
        filename="legacy.json",
        raw_bytes=json.dumps(legacy_payload).encode("utf-8"),
        dry_run=False,
    )
    assert legacy_result.report.rows_rejected == 0
    legacy_goal = Goal.objects.get(name="Legacy Goal")
    assert legacy_goal.icon == ""
    assert legacy_goal.color == ""
