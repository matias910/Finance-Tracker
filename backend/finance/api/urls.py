from __future__ import annotations

from django.urls import path

from finance.api.views import (
    AccountDetailView,
    AccountListCreateView,
    CategoryCapDetailView,
    CategoryCapListCreateView,
    ChangePasswordView,
    CsrfBootstrapView,
    DashboardView,
    DataExportView,
    DataImportView,
    FinanceSettingsView,
    FxCurrentView,
    FxOverrideView,
    FxRefreshView,
    FxTransferCreateView,
    GoalDetailView,
    GoalListCreateView,
    HealthView,
    LoginView,
    LogoutView,
    MeView,
    ScheduledDetailView,
    ScheduledListCreateView,
    ScheduledOccurrenceConfirmView,
    ScheduledOccurrenceSkipView,
    SheetsStatusView,
    SheetsTestPingView,
    SyncVersionView,
    TransactionCategoriesView,
    TransactionDetailView,
    TransactionListCreateView,
)

urlpatterns = [
    # Auth
    path("auth/csrf/", CsrfBootstrapView.as_view(), name="api-auth-csrf"),
    path("auth/login/", LoginView.as_view(), name="api-auth-login"),
    path("auth/logout/", LogoutView.as_view(), name="api-auth-logout"),
    path("auth/me/", MeView.as_view(), name="api-auth-me"),
    path("auth/change-password/", ChangePasswordView.as_view(), name="api-auth-change-password"),
    # FX
    path("fx/current/", FxCurrentView.as_view(), name="api-fx-current"),
    path("fx/refresh/", FxRefreshView.as_view(), name="api-fx-refresh"),
    path("fx/override/", FxOverrideView.as_view(), name="api-fx-override"),
    # Accounts
    path("accounts/", AccountListCreateView.as_view(), name="api-account-list"),
    path("accounts/<int:pk>/", AccountDetailView.as_view(), name="api-account-detail"),
    # Transactions
    path("transactions/", TransactionListCreateView.as_view(), name="api-transaction-list"),
    path(
        "transactions/fx-transfer/",
        FxTransferCreateView.as_view(),
        name="api-transaction-fx-transfer",
    ),
    path(
        "transactions/categories/",
        TransactionCategoriesView.as_view(),
        name="api-transaction-categories",
    ),
    path(
        "transactions/<int:pk>/",
        TransactionDetailView.as_view(),
        name="api-transaction-detail",
    ),
    # Scheduled & Recurring Transactions (V2 Milestone 7.1)
    path("scheduled/", ScheduledListCreateView.as_view(), name="api-scheduled-list"),
    path("scheduled/<int:pk>/", ScheduledDetailView.as_view(), name="api-scheduled-detail"),
    path(
        "scheduled/occurrences/<int:pk>/confirm/",
        ScheduledOccurrenceConfirmView.as_view(),
        name="api-scheduled-occurrence-confirm",
    ),
    path(
        "scheduled/occurrences/<int:pk>/skip/",
        ScheduledOccurrenceSkipView.as_view(),
        name="api-scheduled-occurrence-skip",
    ),
    # Goals
    path("goals/", GoalListCreateView.as_view(), name="api-goal-list"),
    path("goals/<int:pk>/", GoalDetailView.as_view(), name="api-goal-detail"),
    # Optional Soft Category Caps (V2 Milestone 7.2)
    path("category-caps/", CategoryCapListCreateView.as_view(), name="api-category-cap-list"),
    path(
        "category-caps/<int:pk>/",
        CategoryCapDetailView.as_view(),
        name="api-category-cap-detail",
    ),
    # Dashboard, Health, Settings, Export & Sync
    path("dashboard/", DashboardView.as_view(), name="api-dashboard"),
    path("health/", HealthView.as_view(), name="api-health"),
    path("settings/", FinanceSettingsView.as_view(), name="api-settings"),
    path("export/", DataExportView.as_view(), name="api-export"),
    path("import/", DataImportView.as_view(), name="api-import"),
    path("integrations/sheets-status/", SheetsStatusView.as_view(), name="api-sheets-status"),
    path("integrations/sheets-test/", SheetsTestPingView.as_view(), name="api-sheets-test"),
    path("sync-version/", SyncVersionView.as_view(), name="api-sync-version"),
]
