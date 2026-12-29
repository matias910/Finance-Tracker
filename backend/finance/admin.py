from django.contrib import admin

from .models import Account, FinanceSettings, FxRate, Goal, ImportBatch, ImportRowLog, Transaction

admin.site.register(Account)
admin.site.register(Goal)
admin.site.register(FxRate)
admin.site.register(ImportBatch)
admin.site.register(ImportRowLog)
admin.site.register(Transaction)
admin.site.register(FinanceSettings)
