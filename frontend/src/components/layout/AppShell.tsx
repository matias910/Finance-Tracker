import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ArrowLeftRight,
  Eye,
  EyeOff,
  LayoutDashboard,
  Menu,
  Plus,
  Settings,
  Target,
  User,
  Wallet,
  WifiOff,
  X,
} from "lucide-react";

import { useAuth } from "../../features/auth/useAuth";
import { QuickLogDrawer } from "../../features/transactions/QuickLogDrawer";
import {
  QuickLogContext,
  type QuickLogOpenOptions,
} from "../../features/transactions/quickLogContext";
import { api } from "../../lib/api";
import { useAppSettings } from "../../lib/appSettings";
import { haptics } from "../../lib/haptics";
import { useT, type TranslationKey } from "../../lib/i18n";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { FxTransferPayload, TransactionWritePayload } from "../../lib/types";
import { useLiveSync } from "../../lib/useLiveSync";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import {
  TransactionFeedbackProvider,
  useAnimatedPresence,
  useTransactionFeedback,
} from "../motion";
import { BrandMark } from "../ui/BrandMark";

const PRIMARY_NAV: {
  to: string;
  key: TranslationKey;
  icon: typeof LayoutDashboard;
  end: boolean;
}[] = [
  { to: "/", key: "nav.dashboard", icon: LayoutDashboard, end: true },
  { to: "/transactions", key: "nav.transactions", icon: ArrowLeftRight, end: false },
  { to: "/accounts", key: "nav.accounts", icon: Wallet, end: false },
  { to: "/goals", key: "nav.goals", icon: Target, end: false },
];

const SECONDARY_NAV: { to: string; key: TranslationKey; icon: typeof Settings; end: boolean }[] = [
  { to: "/settings", key: "nav.settings", icon: Settings, end: false },
  { to: "/profile", key: "nav.profile", icon: User, end: false },
];

function getPageTitleKey(pathname: string): TranslationKey | null {
  if (pathname === "/") return "nav.dashboard";
  if (pathname.startsWith("/transactions")) return "nav.transactions";
  if (pathname.startsWith("/accounts")) return "nav.accounts";
  if (pathname.startsWith("/goals")) return "nav.goals";
  if (pathname.startsWith("/settings")) return "nav.settings";
  if (pathname.startsWith("/profile")) return "nav.profile";
  return null;
}

function shouldShowQuickLogFab(pathname: string): boolean {
  if (pathname.startsWith("/profile") || pathname.startsWith("/settings")) {
    return false;
  }
  return true;
}

export function AppShell() {
  return (
    <TransactionFeedbackProvider>
      <AppShellContent />
    </TransactionFeedbackProvider>
  );
}

function AppShellContent() {
  const { user } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const { discreetMode, toggleDiscreetMode, sidebarCollapsed, toggleSidebarCollapsed } =
    useAppSettings();
  const { emitTransaction, emitFxTransfer } = useTransactionFeedback();
  const t = useT();

  useLiveSync();

  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogOptions, setQuickLogOptions] = useState<QuickLogOpenOptions>({});
  const [quickLogSessionId, setQuickLogSessionId] = useState(0);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerPresence = useAnimatedPresence(mobileDrawerOpen, 220);

  const openQuickLog = useCallback(
    (options?: QuickLogOpenOptions) => {
      if (isOffline) return;
      setQuickLogOptions(options ?? {});
      setQuickLogSessionId((prev) => prev + 1);
      setQuickLogOpen(true);
    },
    [isOffline],
  );

  const closeQuickLog = useCallback(() => {
    setQuickLogOpen(false);
  }, []);

  const quickLogContextValue = useMemo(() => ({ openQuickLog }), [openQuickLog]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileDrawerOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerOpen]);

  // Global keyboard shortcuts: N or Ctrl/Cmd+K opens QuickLogDrawer when online
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (target.isContentEditable) return true;
      return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing) return;

      const key = event.key.toLowerCase();
      const isCmdK = (event.ctrlKey || event.metaKey) && !event.altKey && key === "k";
      const isPlainN = !event.ctrlKey && !event.metaKey && !event.altKey && key === "n";

      if (!isCmdK && !isPlainN) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (quickLogOpen || mobileDrawerOpen) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;

      if (isCmdK) {
        event.preventDefault();
      }
      if (isOffline) return;

      if (isPlainN) {
        event.preventDefault();
      }
      openQuickLog();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOffline, mobileDrawerOpen, openQuickLog, quickLogOpen]);

  // Prefetch core reference lists so Quick-Log defaults are instant and
  // last-synced read-only data is primed in the Service Worker cache.
  const accountsQuery = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api.listAccounts(),
    staleTime: 60_000,
  });

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: () => api.listGoals(),
    staleTime: 60_000,
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api.transactionCategories(),
    staleTime: 60_000,
  });

  const fxQuery = useQuery({
    queryKey: queryKeys.fx,
    queryFn: () => api.fxCurrent(),
    staleTime: 60_000,
  });

  const createTxnMutation = useMutation({
    mutationFn: (payload: TransactionWritePayload) => api.createTransaction(payload),
    onSuccess: (created) => {
      emitTransaction(created, goalsQuery.data);
      return invalidateFinanceData(queryClient);
    },
  });

  const createFxTransferMutation = useMutation({
    mutationFn: (payload: FxTransferPayload) => api.createFxTransfer(payload),
    onSuccess: (result) => {
      emitFxTransfer(result, goalsQuery.data);
      return invalidateFinanceData(queryClient);
    },
  });

  const titleKey = getPageTitleKey(location.pathname);
  const pageTitle = titleKey ? t(titleKey) : "Finance Tracker";
  const userInitial = (user?.username?.[0] ?? "U").toUpperCase();
  const showQuickLogFab = shouldShowQuickLogFab(location.pathname);
  const fabPresence = useAnimatedPresence(showQuickLogFab, 180);

  const handleHamburgerClick = () => {
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      toggleSidebarCollapsed();
    } else {
      setMobileDrawerOpen((prev) => !prev);
    }
  };

  const renderNavLinks = (collapsed = false, onNavigate?: () => void) => (
    <div className="flex h-full flex-col justify-between py-4">
      <div className="space-y-1 px-2.5">
        {PRIMARY_NAV.map(({ to, key, icon: Icon, end }) => {
          const label = t(key);
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  collapsed ? "justify-center px-0" : ""
                } ${
                  isActive
                    ? "bg-black/[0.06] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:bg-white/[0.09] dark:text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    : "text-muted hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.05]"
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0 stroke-[1.75]" />
              {!collapsed && <span className="truncate">{label}</span>}
            </NavLink>
          );
        })}
      </div>

      <div className="space-y-1 border-t border-hairline px-2.5 pt-3">
        {SECONDARY_NAV.map(({ to, key, icon: Icon, end }) => {
          const label = t(key);
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  collapsed ? "justify-center px-0" : ""
                } ${
                  isActive
                    ? "bg-black/[0.06] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:bg-white/[0.09] dark:text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    : "text-muted hover:bg-black/[0.04] hover:text-ink dark:hover:bg-white/[0.05]"
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0 stroke-[1.75]" />
              {!collapsed && <span className="truncate">{label}</span>}
            </NavLink>
          );
        })}
      </div>
    </div>
  );

  return (
    <QuickLogContext.Provider value={quickLogContextValue}>
      <div className="relative flex min-h-screen text-ink">
        {/* Fixed Atmospheric Backdrop Layer (static radial silk washes + inline SVG film grain) */}
        <div
          aria-hidden="true"
          className="app-atmosphere pointer-events-none fixed inset-0 -z-10"
        />

        {/* Desktop Collapsible Sidebar */}
        <aside
          aria-label="Sidebar navigation"
          className={`glass-chrome hidden shrink-0 border-r border-black/[0.06] transition-[width,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] dark:border-white/[0.07] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col ${
            sidebarCollapsed ? "lg:w-[68px]" : "lg:w-[228px]"
          }`}
        >
          <div
            className={`flex h-14 items-center transition-[padding] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
              sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-5"
            }`}
          >
            <BrandMark className="h-6 w-6 text-accent" />
            {!sidebarCollapsed && (
              <span className="truncate text-sm font-semibold tracking-tight text-ink">
                Finance Tracker
              </span>
            )}
          </div>
          <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto">
            {renderNavLinks(sidebarCollapsed)}
          </nav>
        </aside>

        {/* Mobile / Tablet Slide-out Navigation Drawer */}
        {drawerPresence.mounted && (
          <div
            className={`fixed inset-0 z-50 flex lg:hidden ${
              drawerPresence.state === "exiting" ? "pointer-events-none" : ""
            }`}
            role="dialog"
            aria-modal="true"
          >
            <div
              className={`fixed inset-0 bg-black/55 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
                drawerPresence.state === "open" ? "opacity-100" : "opacity-0"
              }`}
              onClick={() => setMobileDrawerOpen(false)}
              aria-hidden="true"
            />
            <aside
              className={`glass-modal relative z-10 flex h-full w-64 max-w-[80vw] flex-col rounded-r-3xl transition-transform duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                drawerPresence.state === "open" ? "translate-x-0" : "-translate-x-full"
              }`}
            >
              <div className="flex h-14 items-center justify-between px-5">
                <span className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-ink">
                  <BrandMark className="h-6 w-6 text-accent" />
                  Finance Tracker
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1.5 text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.95]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto">
                {renderNavLinks(false, () => setMobileDrawerOpen(false))}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Minimal, Airy Top Bar */}
          <header className="glass-chrome sticky top-0 z-30 border-b border-black/[0.06] dark:border-white/[0.07]">
            <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={handleHamburgerClick}
                  aria-label={t("nav.toggleMenu")}
                  aria-expanded={mobileDrawerOpen || !sidebarCollapsed}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.95]"
                >
                  <Menu className="h-5 w-5 stroke-[1.75]" />
                </button>
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-ink sm:text-base">
                  {pageTitle}
                </h1>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {showQuickLogFab && (
                  <button
                    type="button"
                    onClick={() => {
                      haptics.tap();
                      openQuickLog();
                    }}
                    disabled={isOffline}
                    title={isOffline ? t("nav.offlineTitle") : `${t("nav.quickLog")} (N)`}
                    className="mr-1 hidden items-center gap-2 rounded-full bg-[#111315] px-3.5 py-1.5 text-xs font-medium text-white shadow-[0_2px_10px_rgba(15,23,42,0.18)] transition-[background-color,transform] hover:bg-[#1e2226] active:scale-[0.975] disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-subtle disabled:shadow-none dark:bg-[#F3F4F6] dark:text-[#0B0D0F] dark:shadow-[0_2px_12px_rgba(0,0,0,0.28)] dark:hover:bg-white lg:inline-flex"
                  >
                    <Plus className="h-3.5 w-3.5 stroke-[2.25]" />
                    <span>{t("nav.quickLogShort")}</span>
                    <kbd
                      aria-hidden="true"
                      className="rounded-md bg-white/16 px-1.5 py-0.5 font-sans text-[10px] leading-none font-semibold tracking-wide text-white/85 dark:bg-black/10 dark:text-[#0B0D0F]/75"
                    >
                      N
                    </kbd>
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleDiscreetMode}
                  aria-label={discreetMode ? t("nav.discreetShow") : t("nav.discreetHide")}
                  aria-pressed={discreetMode}
                  title={discreetMode ? t("nav.discreetShow") : t("nav.discreetHide")}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition active:scale-[0.95] ${
                    discreetMode
                      ? "bg-accent-soft text-accent"
                      : "text-muted hover:bg-surface-hover hover:text-ink"
                  }`}
                >
                  {discreetMode ? (
                    <EyeOff className="h-[18px] w-[18px] stroke-[1.75]" />
                  ) : (
                    <Eye className="h-[18px] w-[18px] stroke-[1.75]" />
                  )}
                </button>

                <Link
                  to="/profile"
                  aria-label={t("nav.profile")}
                  title={
                    user?.username ? `${t("nav.profile")} (${user.username})` : t("nav.profile")
                  }
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-black/[0.06] bg-black/[0.04] text-xs font-semibold text-ink transition hover:bg-black/[0.08] active:scale-[0.95] dark:border-white/[0.08] dark:bg-white/[0.06] dark:hover:bg-white/[0.11]"
                >
                  {userInitial}
                </Link>
              </div>
            </div>
          </header>

          {/* Strict Read-Only Offline Banner (ADR-001 #10) */}
          {isOffline && (
            <div
              role="status"
              aria-live="polite"
              className="border-b border-warning/25 bg-warning-soft px-4 py-2 text-xs text-warning sm:px-6"
            >
              <div className="mx-auto flex max-w-[1600px] items-center gap-2">
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong className="font-semibold">{t("nav.offlineTitle")}</strong>{" "}
                  {t("nav.offlineDetail")}
                </span>
              </div>
            </div>
          )}

          <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 sm:pb-24">
            <div key={location.pathname} className="motion-page-enter">
              <Outlet />
            </div>
          </main>
        </div>

        {/* Refined "+" Quick-Log FAB — strictly mobile & tablet portrait (<lg), hidden on /profile & /settings */}
        {fabPresence.mounted && (
          <button
            type="button"
            onClick={() => {
              haptics.tap();
              openQuickLog();
            }}
            disabled={isOffline}
            aria-label={isOffline ? t("nav.quickLogOffline") : t("nav.quickLog")}
            title={isOffline ? t("nav.offlineTitle") : t("nav.quickLog")}
            className={`fixed right-5 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 flex h-13 w-13 items-center justify-center rounded-full bg-accent text-white shadow-[0_8px_24px_color-mix(in_srgb,var(--accent)_34%,transparent)] transition-[transform,opacity,background-color] duration-[var(--dur-fast)] ease-[var(--ease-emphasized)] hover:scale-[1.03] hover:bg-accent-hover active:scale-[0.975] disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-subtle disabled:shadow-none disabled:hover:scale-100 sm:right-7 sm:bottom-7 lg:hidden ${
              fabPresence.state === "open"
                ? "scale-100 opacity-100"
                : "pointer-events-none scale-75 opacity-0"
            }`}
          >
            <Plus className="h-6 w-6 stroke-[2.25]" />
          </button>
        )}

        {/* Unified Quick-Log Bottom Sheet / Drawer */}
        <QuickLogDrawer
          open={quickLogOpen && !isOffline}
          onClose={closeQuickLog}
          accounts={accountsQuery.data ?? []}
          goals={goalsQuery.data ?? []}
          categories={categoriesQuery.data ?? { expense: [], income: [] }}
          liveFxRate={fxQuery.data?.rate ?? null}
          isSubmitting={createTxnMutation.isPending || createFxTransferMutation.isPending}
          isOffline={isOffline}
          sessionKey={quickLogSessionId}
          initialGoalId={quickLogOptions.initialGoalId ?? null}
          initialType={quickLogOptions.initialType ?? "Expense"}
          onCreateTransaction={async (payload) => {
            await createTxnMutation.mutateAsync(payload);
          }}
          onCreateFxTransfer={async (payload) => {
            await createFxTransferMutation.mutateAsync(payload);
          }}
        />
      </div>
    </QuickLogContext.Provider>
  );
}
