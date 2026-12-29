from __future__ import annotations

from rest_framework.throttling import SimpleRateThrottle


class LoginRateThrottle(SimpleRateThrottle):
    """IP-based rate limiter for POST /api/auth/login/."""

    scope = "login"

    def get_cache_key(self, request, view) -> str | None:
        ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}
