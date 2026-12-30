from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _test_http_and_cache_defaults(settings, tmp_path):
    """Run pytest HTTP test clients without forced HTTPS redirects and with fast LocMemCache.

    Production security settings remain enabled by default in config.settings when DEBUG=False.
    Tests that specifically verify DatabaseCache or HTTPS redirect behavior use override_settings.
    """
    settings.SECURE_SSL_REDIRECT = False
    settings.SESSION_COOKIE_SECURE = False
    settings.CSRF_COOKIE_SECURE = False
    settings.CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "pytest-locmem",
        }
    }
    static_dir = tmp_path / "staticfiles"
    static_dir.mkdir(exist_ok=True)
    settings.STATIC_ROOT = static_dir
    settings.SHEETS_WEBHOOK_URL = ""
    settings.SHEETS_WEBHOOK_SECRET = ""
