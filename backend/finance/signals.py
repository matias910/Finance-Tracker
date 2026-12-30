from __future__ import annotations

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from finance.models import (
    Account,
    CategoryCap,
    FinanceSettings,
    FxRate,
    Goal,
    ScheduledOccurrence,
    ScheduledTransaction,
    Transaction,
)
from finance.services.sync import bump_sync_version


@receiver(post_save, sender=Transaction)
@receiver(post_delete, sender=Transaction)
@receiver(post_save, sender=Account)
@receiver(post_delete, sender=Account)
@receiver(post_save, sender=Goal)
@receiver(post_delete, sender=Goal)
@receiver(post_save, sender=FxRate)
@receiver(post_delete, sender=FxRate)
@receiver(post_save, sender=ScheduledTransaction)
@receiver(post_delete, sender=ScheduledTransaction)
@receiver(post_save, sender=ScheduledOccurrence)
@receiver(post_delete, sender=ScheduledOccurrence)
@receiver(post_save, sender=CategoryCap)
@receiver(post_delete, sender=CategoryCap)
def _bump_sync_version_on_domain_change(sender, **kwargs) -> None:
    if kwargs.get("raw", False):
        return
    bump_sync_version()


@receiver(post_save, sender=FinanceSettings)
def _bump_sync_version_on_settings_change(sender, created: bool = False, **kwargs) -> None:
    if kwargs.get("raw", False) or created:
        return
    bump_sync_version()
