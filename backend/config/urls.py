from __future__ import annotations

from pathlib import Path

from django.conf import settings
from django.contrib import admin
from django.db import DatabaseError, connection
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.urls import include, path, re_path


def healthz_view(request: HttpRequest) -> JsonResponse:
    """Unauthenticated liveness/readiness endpoint for container and PaaS healthchecks.

    Exposes only DB reachability status — never any financial data.
    """
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except DatabaseError:
        response = JsonResponse({"status": "error"}, status=503)
    else:
        response = JsonResponse({"status": "ok"}, status=200)
    response["Cache-Control"] = "no-store"
    return response


def spa_index_view(request: HttpRequest) -> HttpResponse:
    """Serve the built Vite PWA index.html for client-side SPA routes.

    Explicitly attaches Cache-Control: no-cache so deep-link reloads after a deploy
    always fetch the latest HTML referencing current hashed asset bundles.
    """
    index_path = Path(settings.FRONTEND_DIST_DIR) / "index.html"
    if not index_path.is_file():
        return HttpResponse("Frontend bundle not found.", status=404, content_type="text/plain")
    response = HttpResponse(
        index_path.read_bytes(),
        content_type="text/html; charset=utf-8",
    )
    response["Cache-Control"] = "no-cache"
    return response


urlpatterns = [
    path("healthz/", healthz_view, name="healthz"),
    path("admin/", admin.site.urls),
    path("api/", include("finance.api.urls")),
]

if settings.SERVE_FRONTEND:
    urlpatterns += [
        re_path(r"^(?!api/|admin/|static/|healthz/).*$", spa_index_view, name="spa-index"),
    ]
