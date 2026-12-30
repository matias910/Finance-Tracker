import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  Download,
  FileArchive,
  FileJson,
  LayoutDashboard,
  LogOut,
  Plus,
  Target,
  Wallet,
  WifiOff,
} from "lucide-react";

import { useAuth } from "../../features/auth/useAuth";
import { QuickLogDrawer } from "../../features/transactions/QuickLogDrawer";
import { api } from "../../lib/api";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { FxTransferPayload, TransactionWritePayload } from "../../lib/types";
import { useLiveSync } from "../../lib/useLiveSync";
import { useOnlineStatus } from "../../lib/useOnlineStatus";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight, end: false },
  { to: "/accounts", label: "Accounts", icon: Wallet, end: false },
  { to: "/goals", label: "Goals", icon: Target, end: false },
];

export function AppShell() {
  const { user, logoutMutation } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;

  useLiveSync();

  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<"json" | "csv" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [exportMenuOpen]);

  const handleExport = async (format: "json" | "csv") => {
    if (isOffline || exportingFormat) return;
    setExportError(null);
    setExportingFormat(format);
    setExportMenuOpen(false);
    try {
      const response = await fetch(`/api/export/?format=${format}`, {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error(`Export failed (${response.status}).`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const fallbackExt = format === "csv" ? "zip" : "json";
      const filename =
        filenameMatch?.[1] ??
        `finance-tracker-export-${new Date().toISOString().slice(0, 10)}.${fallbackExt}`;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setExportError("Could not download export. Please check your connection and try again.");
    } finally {
      setExportingFormat(null);
    }
  };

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
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const createFxTransferMutation = useMutation({
    mutationFn: (payload: FxTransferPayload) => api.createFxTransfer(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#080b0e] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0d1216]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2 sm:gap-5">
            <span className="flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight text-emerald-300">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
              <span className="hidden sm:inline">Finance Tracker</span>
            </span>

            <nav
              aria-label="Primary navigation"
              className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1"
            >
              {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition sm:gap-1.5 sm:px-3 sm:text-sm ${
                      isActive
                        ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35"
                        : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                    }`
                  }
                >
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {user?.username && (
              <span className="hidden text-xs text-slate-400 md:inline">{user.username}</span>
            )}
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((prev) => !prev)}
                disabled={isOffline || exportingFormat !== null}
                aria-label="Export data"
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                title={isOffline ? "Export requires a network connection" : "Export data"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-45 sm:px-2.5"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {exportingFormat ? "Exporting..." : "Export"}
                </span>
              </button>

              {exportMenuOpen && !isOffline && (
                <div
                  role="menu"
                  aria-label="Export options"
                  className="absolute right-0 mt-1.5 w-44 rounded-xl border border-slate-700/90 bg-[#0d1216] p-1 shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport("json")}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-200 transition hover:bg-slate-800/80 hover:text-emerald-300"
                  >
                    <FileJson className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Export JSON</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleExport("csv")}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-200 transition hover:bg-slate-800/80 hover:text-emerald-300"
                  >
                    <FileArchive className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Export CSV (.zip)</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={logoutMutation.isPending || isOffline}
              title={isOffline ? "Sign out requires a network connection" : "Sign out"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-45 sm:px-2.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Strict Read-Only Offline Banner (ADR-001 #10) */}
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-amber-500/35 bg-amber-500/15 px-3 py-2 text-xs text-amber-200 sm:px-5"
        >
          <div className="mx-auto flex max-w-[1600px] items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
            <span>
              <strong className="font-semibold text-amber-100">Offline — Read-only mode.</strong>{" "}
              Showing last-synced data. Adding or editing transactions requires a network
              connection.
            </span>
          </div>
        </div>
      )}

      {exportError && (
        <div
          role="alert"
          className="border-b border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200 sm:px-5"
        >
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2">
            <span>{exportError}</span>
            <button
              type="button"
              onClick={() => setExportError(null)}
              className="rounded px-2 py-0.5 text-[11px] font-medium text-rose-100 hover:bg-rose-500/25"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1600px] px-3 py-3 pb-24 sm:px-5 sm:py-4 sm:pb-24">
        <Outlet />
      </main>

      {/* Persistent "+" Quick-Log FAB */}
      <button
        type="button"
        onClick={() => setQuickLogOpen(true)}
        disabled={isOffline}
        aria-label={
          isOffline ? "Quick log transaction (disabled while offline)" : "Quick log transaction"
        }
        title={isOffline ? "Offline — read-only mode" : "Quick log transaction"}
        className="fixed right-4 bottom-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-slate-950 shadow-[0_8px_24px_rgba(16,185,129,0.4)] transition hover:scale-105 hover:bg-emerald-400 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 disabled:shadow-none disabled:hover:scale-100 sm:right-6 sm:bottom-6"
      >
        <Plus className="h-7 w-7 stroke-[2.5]" />
      </button>

      {/* Unified Quick-Log Bottom Sheet / Drawer */}
      {quickLogOpen && !isOffline && (
        <QuickLogDrawer
          open={quickLogOpen}
          onClose={() => setQuickLogOpen(false)}
          accounts={accountsQuery.data ?? []}
          goals={goalsQuery.data ?? []}
          categories={categoriesQuery.data ?? { expense: [], income: [] }}
          liveFxRate={fxQuery.data?.rate ?? null}
          isSubmitting={createTxnMutation.isPending || createFxTransferMutation.isPending}
          isOffline={isOffline}
          onCreateTransaction={async (payload) => {
            await createTxnMutation.mutateAsync(payload);
          }}
          onCreateFxTransfer={async (payload) => {
            await createFxTransferMutation.mutateAsync(payload);
          }}
        />
      )}
    </div>
  );
}
