from __future__ import annotations

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient

User = get_user_model()


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def owner_user(db):
    return User.objects.create_user(
        username="matias",
        email="matias@example.com",
        password="VeryStrongPassword!2026",
    )


@pytest.mark.django_db
@pytest.mark.parametrize(
    "url",
    [
        "/api/auth/me/",
        "/api/fx/current/",
        "/api/accounts/",
        "/api/transactions/",
        "/api/transactions/categories/",
        "/api/goals/",
        "/api/dashboard/",
        "/api/health/",
        "/api/settings/",
    ],
)
def test_all_protected_endpoints_require_authentication(url: str) -> None:
    client = APIClient()
    resp = client.get(url)
    assert resp.status_code == 403


@pytest.mark.django_db
def test_no_public_signup_routes_exist() -> None:
    client = APIClient()
    assert client.post("/api/auth/register/", {}).status_code == 404
    assert client.post("/api/auth/signup/", {}).status_code == 404


@pytest.mark.django_db
def test_csrf_bootstrap_login_me_and_logout_flow(owner_user) -> None:
    client = APIClient(enforce_csrf_checks=True)

    # 1. Bootstrap CSRF cookie
    csrf_resp = client.get("/api/auth/csrf/")
    assert csrf_resp.status_code == 200
    assert "csrftoken" in csrf_resp.cookies
    csrf_token = csrf_resp.cookies["csrftoken"].value

    # 2. POST login without CSRF header must be rejected
    no_csrf_resp = client.post(
        "/api/auth/login/",
        {"username": "matias", "password": "VeryStrongPassword!2026"},
        format="json",
    )
    assert no_csrf_resp.status_code == 403

    # 3. POST login with valid CSRF token succeeds and sets HttpOnly/SameSite session cookie
    login_resp = client.post(
        "/api/auth/login/",
        {"username": "matias", "password": "VeryStrongPassword!2026"},
        format="json",
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert login_resp.status_code == 200
    assert login_resp.json() == {
        "authenticated": True,
        "username": "matias",
        "email": "matias@example.com",
    }
    session_cookie = login_resp.cookies["sessionid"]
    assert session_cookie["httponly"] is True
    assert session_cookie["samesite"] == "Lax"

    # 4. /api/auth/me/ returns authenticated user
    me_resp = client.get("/api/auth/me/")
    assert me_resp.status_code == 200
    assert me_resp.json()["username"] == "matias"

    # 5. Logout clears session
    new_csrf = client.cookies["csrftoken"].value
    logout_resp = client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=new_csrf)
    assert logout_resp.status_code == 200

    assert client.get("/api/auth/me/").status_code == 403


@pytest.mark.django_db
def test_login_rate_limiting_blocks_brute_force(owner_user) -> None:
    client = APIClient()
    # Default LOGIN_RATE_LIMIT is 5/min
    for _ in range(5):
        resp = client.post(
            "/api/auth/login/",
            {"username": "matias", "password": "wrong-password"},
            format="json",
        )
        assert resp.status_code == 401

    throttled = client.post(
        "/api/auth/login/",
        {"username": "matias", "password": "VeryStrongPassword!2026"},
        format="json",
    )
    assert throttled.status_code == 429
