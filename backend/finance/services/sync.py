from __future__ import annotations

from django.db.models import F

from finance.models import FinanceSettings


def get_sync_version() -> int:
    """Return the current monotonic sync version with a single-row PK lookup."""
    version = FinanceSettings.objects.filter(pk=1).values_list("sync_version", flat=True).first()
    if version is not None:
        return int(version)
    return int(FinanceSettings.get_solo().sync_version)


def bump_sync_version() -> int:
    """Atomically increment the monotonic sync version on the singleton FinanceSettings row.

    Uses QuerySet.update() with an F() expression so it is concurrency-safe across workers
    and never re-triggers post_save signals.
    """
    updated = FinanceSettings.objects.filter(pk=1).update(
        sync_version=F("sync_version") + 1,
    )
    if updated == 0:
        FinanceSettings.get_solo()
        FinanceSettings.objects.filter(pk=1).update(
            sync_version=F("sync_version") + 1,
        )
    return get_sync_version()
