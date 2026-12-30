import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileText,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  X,
} from "lucide-react";

import { Collapsible, ModalPortal, useAnimatedPresence } from "../../components/motion";
import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { api } from "../../lib/api";
import { useAppSettings, useFormatters, type LanguagePreference } from "../../lib/appSettings";
import { getCategoryIconBadge } from "../../lib/categoryIcons";
import { useT, type TranslationKey } from "../../lib/i18n";
import { isNegativeMoney, isZeroMoney, MASKED_AMOUNT } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type {
  DailySummary,
  FxTransferPayload,
  Transaction,
  TransactionType,
  TransactionWritePayload,
} from "../../lib/types";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { FxTransferModal } from "./FxTransferModal";
import { ScheduledView } from "./ScheduledView";
import { TransactionFormModal } from "./TransactionFormModal";
import { TransactionReceiptCard } from "./TransactionReceiptCard";

const PAGE_SIZE = 50;

type TransactionsViewMode = "statement" | "table";
const TRANSACTIONS_VIEW_STORAGE_KEY = "ft:transactionsView";

function readInitialViewMode(): TransactionsViewMode {
  if (typeof window === "undefined") return "statement";
  try {
    const stored = window.localStorage.getItem(TRANSACTIONS_VIEW_STORAGE_KEY);
    return stored === "table" ? "table" : "statement";
  } catch {
    return "statement";
  }
}

function writeViewMode(mode: TransactionsViewMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TRANSACTIONS_VIEW_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

const BELOW_LG_QUERY = "(max-width: 1023px)";

function useIsBelowLg(): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(BELOW_LG_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(BELOW_LG_QUERY);
    setMatches(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return matches;
}

const SHORT_MONTHS_EN = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];
const SHORT_MONTHS_ES = [
  "ENE",
  "FEB",
  "MAR",
  "ABR",
  "MAY",
  "JUN",
  "JUL",
  "AGO",
  "SEP",
  "OCT",
  "NOV",
  "DIC",
];
const WEEKDAYS_EN = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const WEEKDAYS_ES = ["DOMINGO", "LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO"];

/**
 * Timezone-safe localized date header parts using explicit local calendar parts
 * so UTC-midnight parsing never shifts dates/weekdays backward in America/Bogota.
 */
function formatStatementDateParts(
  isoDate: string,
  language: LanguagePreference,
): { dateLabel: string; weekdayLabel: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return { dateLabel: isoDate, weekdayLabel: "" };
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const localDate = new Date(year, monthIdx, day);
  const weekdayIdx = localDate.getDay();

  if (language === "es") {
    const mon = SHORT_MONTHS_ES[monthIdx] ?? "";
    const weekday = WEEKDAYS_ES[weekdayIdx] ?? "";
    return { dateLabel: `${day} ${mon}`, weekdayLabel: weekday };
  }
  const mon = SHORT_MONTHS_EN[monthIdx] ?? "";
  const weekday = WEEKDAYS_EN[weekdayIdx] ?? "";
  return { dateLabel: `${mon} ${day}`, weekdayLabel: weekday };
}

const TYPE_KEY_MAP: Record<TransactionType, TranslationKey> = {
  Expense: "txn.type.Expense",
  Income: "txn.type.Income",
  Transfer: "txn.type.Transfer",
  Lend: "txn.type.Lend",
  Return: "txn.type.Return",
};

function formatDailyNetPart(
  raw: string,
  currency: "COP" | "USD",
  fmt: ReturnType<typeof useFormatters>,
): { text: string; pillClass: string } {
  const neg = isNegativeMoney(raw);
  const zero = isZeroMoney(raw);
  const formatted =
    currency === "COP" ? fmt.cop(raw) : fmt.usd(raw, { decimals: 2, prefix: "US$" });
  const pillClass = neg
    ? "bg-expense-soft text-expense"
    : zero
      ? "bg-surface-2 text-muted"
      : "bg-positive-soft text-positive";

  if (formatted === MASKED_AMOUNT) {
    return { text: MASKED_AMOUNT, pillClass };
  }
  if (neg || zero) {
    return { text: formatted, pillClass };
  }
  return { text: `+${formatted}`, pillClass };
}

const VALID_TXN_TYPES = new Set(["Expense", "Income", "Transfer", "Lend", "Return"]);
const VALID_CURRENCIES = new Set(["COP", "USD"]);

function readValidTypeParam(raw: string | null): string {
  return raw && VALID_TXN_TYPES.has(raw) ? raw : "";
}

function readValidCurrencyParam(raw: string | null): string {
  const upper = raw?.toUpperCase() ?? "";
  return VALID_CURRENCIES.has(upper) ? upper : "";
}

const TYPE_BADGE: Record<string, string> = {
  Income: "bg-positive-soft text-positive",
  Expense: "bg-expense-soft text-expense",
  Transfer: "bg-info-soft text-info",
  Lend: "bg-warning-soft text-warning",
  Return: "bg-positive-soft text-positive",
};

function signedAmountDisplay(
  txn: Transaction,
  formatMoneyFn: (raw: string, currency: Transaction["currency"]) => string,
): { text: string; toneClass: string } {
  const formatted = formatMoneyFn(txn.amount, txn.currency);
  if (formatted === MASKED_AMOUNT) {
    return {
      text: MASKED_AMOUNT,
      toneClass:
        txn.transaction_type === "Income"
          ? "text-positive"
          : txn.transaction_type === "Expense"
            ? "text-expense"
            : "text-ink",
    };
  }
  if (txn.transaction_type === "Income") {
    return { text: `+${formatted}`, toneClass: "text-positive" };
  }
  if (txn.transaction_type === "Expense") {
    return { text: `-${formatted}`, toneClass: "text-expense" };
  }
  return { text: formatted, toneClass: "text-ink" };
}

export function TransactionsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const isBelowLg = useIsBelowLg();
  const fmt = useFormatters();
  const { language } = useAppSettings();
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: "ledger" | "scheduled" =
    searchParams.get("tab") === "scheduled" ? "scheduled" : "ledger";
  const [scheduledModalOpen, setScheduledModalOpen] = useState(false);

  const [viewMode, setViewMode] = useState<TransactionsViewMode>(() => readInitialViewMode());
  const [selectedTxnId, setSelectedTxnId] = useState<number | null>(null);
  const [mobileReceiptOpen, setMobileReceiptOpen] = useState(false);
  const mobileReceiptPresence = useAnimatedPresence(mobileReceiptOpen && isBelowLg, 220);

  const handleViewModeChange = (mode: TransactionsViewMode) => {
    setViewMode(mode);
    writeViewMode(mode);
    if (mode === "table") {
      setMobileReceiptOpen(false);
    }
  };

  const handleTabChange = (nextTab: "ledger" | "scheduled") => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === "scheduled") {
      next.set("tab", "scheduled");
    } else {
      next.delete("tab");
    }
    setSearchParams(next, { replace: true });
  };

  const [search, setSearch] = useState("");
  const [txnType, setTxnType] = useState(() => readValidTypeParam(searchParams.get("type")));
  const [category, setCategory] = useState(() => searchParams.get("category")?.trim() ?? "");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState(() =>
    readValidCurrencyParam(searchParams.get("currency")),
  );
  const [goalId, setGoalId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [missingFx, setMissingFx] = useState(searchParams.get("missing_fx") === "true");
  const [filtersOpen, setFiltersOpen] = useState(searchParams.get("missing_fx") === "true");
  const [offset, setOffset] = useState(0);

  const syncUrlParams = (overrides: {
    type?: string;
    category?: string;
    currency?: string;
    missingFx?: boolean;
  }) => {
    const nextType = overrides.type !== undefined ? overrides.type : txnType;
    const nextCategory = overrides.category !== undefined ? overrides.category : category;
    const nextCurrency = overrides.currency !== undefined ? overrides.currency : currency;
    const nextMissingFx = overrides.missingFx !== undefined ? overrides.missingFx : missingFx;

    const next = new URLSearchParams();
    if (nextCategory) next.set("category", nextCategory);
    if (nextType) next.set("type", nextType);
    if (nextCurrency) next.set("currency", nextCurrency);
    if (nextMissingFx) next.set("missing_fx", "true");
    setSearchParams(next, { replace: true });
  };

  const [formOpen, setFormOpen] = useState(false);
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null);
  const [fxModalOpen, setFxModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [lastDeleteTarget, setLastDeleteTarget] = useState<Transaction | null>(null);

  const deletePresence = useAnimatedPresence(deleteTarget !== null, 200);
  const activeDeleteTarget = deleteTarget ?? lastDeleteTarget;

  const openDeleteModal = (txn: Transaction) => {
    setLastDeleteTarget(txn);
    setDeleteTarget(txn);
  };

  const activeFilterCount = [
    txnType,
    category,
    accountId,
    currency,
    goalId,
    dateFrom,
    dateTo,
    missingFx ? "1" : "",
  ].filter(Boolean).length;

  const filterParams = {
    limit: PAGE_SIZE,
    offset,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(txnType ? { transaction_type: txnType } : {}),
    ...(category ? { category } : {}),
    ...(accountId ? { account_id: accountId } : {}),
    ...(currency ? { currency } : {}),
    ...(goalId ? { goal_id: goalId } : {}),
    ...(dateFrom ? { date_from: dateFrom } : {}),
    ...(dateTo ? { date_to: dateTo } : {}),
    ...(missingFx ? { missing_fx: "true" } : {}),
  };

  const txnsQuery = useQuery({
    queryKey: queryKeys.transactions(filterParams),
    queryFn: () => api.listTransactions(filterParams),
  });

  const accountsQuery = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api.listAccounts(),
  });

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: () => api.listGoals(),
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => api.transactionCategories(),
  });

  const fxQuery = useQuery({
    queryKey: queryKeys.fx,
    queryFn: () => api.fxCurrent(),
  });

  const scheduledQuery = useQuery({
    queryKey: queryKeys.scheduled,
    queryFn: () => api.listScheduled(),
  });
  const pendingScheduledCount = scheduledQuery.data?.pending_count ?? 0;

  const createMutation = useMutation({
    mutationFn: (payload: TransactionWritePayload) => api.createTransaction(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<TransactionWritePayload> }) =>
      api.updateTransaction(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, deleteLinked }: { id: number; deleteLinked: boolean }) =>
      api.deleteTransaction(id, deleteLinked),
    onSuccess: () => {
      setDeleteTarget(null);
      return invalidateFinanceData(queryClient);
    },
  });

  const fxTransferMutation = useMutation({
    mutationFn: (payload: FxTransferPayload) => api.createFxTransfer(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const resetFilters = () => {
    setSearch("");
    setTxnType("");
    setCategory("");
    setAccountId("");
    setCurrency("");
    setGoalId("");
    setDateFrom("");
    setDateTo("");
    setMissingFx(false);
    setOffset(0);
    setSearchParams({}, { replace: true });
  };

  const isAllChipActive =
    !txnType &&
    !currency &&
    !category &&
    !accountId &&
    !goalId &&
    !dateFrom &&
    !dateTo &&
    !missingFx;

  const handleQuickTypeToggle = (targetType: "Expense" | "Income" | "Transfer") => {
    const nextType = txnType === targetType ? "" : targetType;
    setTxnType(nextType);
    setOffset(0);
    syncUrlParams({ type: nextType });
  };

  const handleQuickUsdToggle = () => {
    const nextCurrency = currency === "USD" ? "" : "USD";
    setCurrency(nextCurrency);
    setOffset(0);
    syncUrlParams({ currency: nextCurrency });
  };

  const handleClearCategory = () => {
    setCategory("");
    setOffset(0);
    syncUrlParams({ category: "" });
  };

  const data = txnsQuery.data;
  const results = useMemo(() => data?.results ?? [], [data?.results]);
  const dailySummaries: Record<string, DailySummary> = useMemo(
    () => data?.daily_summaries ?? {},
    [data?.daily_summaries],
  );
  const totalCount = data?.count ?? 0;
  const pageStart = totalCount === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + PAGE_SIZE, totalCount);

  const selectedTxn = useMemo(() => {
    if (results.length === 0) return null;
    if (selectedTxnId !== null) {
      const match = results.find((r) => r.id === selectedTxnId);
      if (match) return match;
    }
    return results[0] ?? null;
  }, [results, selectedTxnId]);

  // Desktop ArrowUp / ArrowDown keyboard navigation through visible statement rows
  useEffect(() => {
    if (
      activeTab !== "ledger" ||
      viewMode !== "statement" ||
      isBelowLg ||
      formOpen ||
      fxModalOpen ||
      deleteTarget !== null ||
      mobileReceiptOpen ||
      results.length === 0
    ) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      const currentIdx = selectedTxn ? results.findIndex((r) => r.id === selectedTxn.id) : -1;
      if (e.key === "ArrowDown") {
        const nextIdx = currentIdx < results.length - 1 ? currentIdx + 1 : 0;
        setSelectedTxnId(results[nextIdx].id);
      } else {
        const prevIdx = currentIdx > 0 ? currentIdx - 1 : results.length - 1;
        setSelectedTxnId(results[prevIdx].id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab,
    viewMode,
    isBelowLg,
    formOpen,
    fxModalOpen,
    deleteTarget,
    mobileReceiptOpen,
    results,
    selectedTxn,
  ]);

  const groupedByDate = useMemo(() => {
    const groups: { date: string; items: Transaction[] }[] = [];
    for (const txn of results) {
      const last = groups[groups.length - 1];
      if (last && last.date === txn.date) {
        last.items.push(txn);
      } else {
        groups.push({ date: txn.date, items: [txn] });
      }
    }
    return groups;
  }, [results]);

  return (
    <div className="space-y-4">
      {/* Compact Header Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-0.5">
        <div className="flex items-center gap-3">
          {/* Segmented Ledger | Scheduled Switcher */}
          <div
            role="tablist"
            aria-label="Transactions view"
            className="inline-flex items-center rounded-full bg-surface p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ledger"}
              onClick={() => handleTabChange("ledger")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                activeTab === "ledger"
                  ? "bg-surface-2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              {t("txn.tab.ledger")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "scheduled"}
              onClick={() => handleTabChange("scheduled")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                activeTab === "scheduled"
                  ? "bg-surface-2 text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              <span>{t("txn.tab.scheduled")}</span>
              {pendingScheduledCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white tabular-nums">
                  {pendingScheduledCount}
                </span>
              )}
            </button>
          </div>

          {activeTab === "ledger" && (
            <p className="text-xs font-medium text-muted tabular-nums">
              {txnsQuery.isLoading
                ? "Loading..."
                : `${totalCount} ${totalCount === 1 ? "entry" : "entries"}`}
            </p>
          )}
        </div>

        {activeTab === "ledger" ? (
          <div className="flex flex-wrap items-center gap-2">
            {/* Statement | Table View Switcher */}
            <div
              role="group"
              aria-label="Ledger layout mode"
              className="inline-flex items-center rounded-full bg-surface p-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === "statement"}
                onClick={() => handleViewModeChange("statement")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  viewMode === "statement"
                    ? "bg-surface-2 text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{t("txn.view.statement")}</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "table"}
                onClick={() => handleViewModeChange("table")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  viewMode === "table"
                    ? "bg-surface-2 text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>{t("txn.view.table")}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={isOffline}
              title={isOffline ? "Available when online" : "Create linked FX conversion"}
              onClick={() => setFxModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-surface-2 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-info" />
              {t("txn.fxTransfer")}
            </button>
            <button
              type="button"
              disabled={isOffline}
              title={isOffline ? t("common.offlineDisabled") : t("txn.newTransaction")}
              onClick={() => {
                setEditingTxn(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("txn.newTransaction")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("sched.newRule")}
            onClick={() => setScheduledModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("sched.newRule")}
          </button>
        )}
      </div>

      {activeTab === "scheduled" ? (
        <ScheduledView
          data={scheduledQuery.data}
          isLoading={scheduledQuery.isLoading}
          accounts={accountsQuery.data ?? []}
          goals={goalsQuery.data ?? []}
          categories={categoriesQuery.data ?? { expense: [], income: [] }}
          liveFxRate={fxQuery.data?.rate ?? null}
          isOffline={isOffline}
          createModalOpen={scheduledModalOpen}
          onCloseCreateModal={() => setScheduledModalOpen(false)}
        />
      ) : (
        <>
          {/* Single Clean Search Input + Collapsible Filters Button */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
                <input
                  type="text"
                  aria-label="Search transactions"
                  placeholder={t("txn.searchPlaceholder")}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setOffset(0);
                  }}
                  className="w-full rounded-full border border-hairline-strong bg-surface py-2.5 pr-9 pl-9 text-xs text-ink placeholder:text-subtle focus:border-accent focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearch("");
                      setOffset(0);
                    }}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-subtle hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setFiltersOpen((prev) => !prev)}
                aria-expanded={filtersOpen}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-medium transition active:scale-[0.97] ${
                  filtersOpen || activeFilterCount > 0
                    ? "bg-accent-soft text-accent"
                    : "bg-surface text-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{t("txn.filters")}</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* One-Tap Quick Filter Chips (synchronized with Filter Drawer & URL) */}
            <div
              role="group"
              aria-label="Quick transaction filters"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              <button
                type="button"
                aria-pressed={isAllChipActive}
                onClick={resetFilters}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition active:scale-[0.97] ${
                  isAllChipActive
                    ? "bg-accent-soft text-accent"
                    : "bg-surface text-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                {t("txn.chip.all")}
              </button>

              {(
                [
                  { type: "Expense", key: "txn.chip.expenses" },
                  { type: "Income", key: "txn.chip.income" },
                  { type: "Transfer", key: "txn.chip.transfers" },
                ] as const
              ).map(({ type, key }) => {
                const active = txnType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleQuickTypeToggle(type)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition active:scale-[0.97] ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "bg-surface text-muted hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    {t(key)}
                  </button>
                );
              })}

              <button
                type="button"
                aria-pressed={currency === "USD"}
                onClick={handleQuickUsdToggle}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition active:scale-[0.97] ${
                  currency === "USD"
                    ? "bg-info-soft text-info"
                    : "bg-surface text-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                {t("txn.chip.usd")}
              </button>

              {category && (
                <button
                  type="button"
                  onClick={handleClearCategory}
                  aria-label={`Clear category filter ${category}`}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent transition hover:opacity-85 active:scale-[0.97]"
                >
                  <span>
                    {t("txn.categoryFilter")}: {category}
                  </span>
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Collapsible Filter Drawer */}
            <Collapsible open={filtersOpen}>
              <div className="grid grid-cols-1 gap-2.5 rounded-3xl bg-surface p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <select
                  aria-label="Filter by type"
                  value={txnType}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setTxnType(nextType);
                    setOffset(0);
                    syncUrlParams({ type: nextType });
                  }}
                  className="rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">{t("txn.allTypes")}</option>
                  <option value="Expense">Expense</option>
                  <option value="Income">Income</option>
                  <option value="Transfer">Transfer</option>
                  <option value="Lend">Lend</option>
                  <option value="Return">Return</option>
                </select>

                <select
                  aria-label="Filter by account"
                  value={accountId}
                  onChange={(e) => {
                    setAccountId(e.target.value);
                    setOffset(0);
                  }}
                  className="rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">{t("txn.allAccounts")}</option>
                  {(accountsQuery.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by currency"
                  value={currency}
                  onChange={(e) => {
                    const nextCurrency = e.target.value;
                    setCurrency(nextCurrency);
                    setOffset(0);
                    syncUrlParams({ currency: nextCurrency });
                  }}
                  className="rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">{t("txn.allCurrencies")}</option>
                  <option value="COP">COP</option>
                  <option value="USD">USD</option>
                </select>

                <select
                  aria-label="Filter by goal"
                  value={goalId}
                  onChange={(e) => {
                    setGoalId(e.target.value);
                    setOffset(0);
                  }}
                  className="rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">{t("txn.allGoals")}</option>
                  {(goalsQuery.data ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  aria-label="Filter date from"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setOffset(0);
                  }}
                  className="rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                />

                <input
                  type="date"
                  aria-label="Filter date to"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setOffset(0);
                  }}
                  className="rounded-lg border border-hairline-strong bg-surface-2 px-2.5 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                />

                <label className="flex items-center gap-2 text-muted">
                  <input
                    type="checkbox"
                    checked={missingFx}
                    onChange={(e) => {
                      const nextMissing = e.target.checked;
                      setMissingFx(nextMissing);
                      setOffset(0);
                      syncUrlParams({ missingFx: nextMissing });
                    }}
                    className="rounded border-hairline-strong accent-accent"
                  />
                  <span>{t("txn.missingFxOnly")}</span>
                </label>

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-xs font-medium text-muted underline underline-offset-2 transition hover:text-ink active:scale-[0.97]"
                  >
                    {t("txn.clearFilters")}
                  </button>
                </div>
              </div>
            </Collapsible>
          </div>

          {/* Statement Mode (default) OR Table Mode Fallback */}
          {viewMode === "statement" ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[3fr_2fr] lg:items-start">
              {/* Left (60% on lg+, full width on <lg) — Grouped Statement Feed */}
              <div className="space-y-4">
                {txnsQuery.isLoading && (
                  <div className="rounded-3xl bg-surface px-5 py-12 text-center text-xs text-muted">
                    {t("txn.loading")}
                  </div>
                )}

                {!txnsQuery.isLoading && results.length === 0 && (
                  <div className="rounded-3xl bg-surface px-5 py-12 text-center text-xs text-subtle">
                    {t("txn.empty")}
                  </div>
                )}

                {!txnsQuery.isLoading && groupedByDate.length > 0 && (
                  <div className="space-y-3.5">
                    {groupedByDate.map((group) => {
                      const summary = dailySummaries[group.date];
                      const copPart =
                        summary?.cop_net != null
                          ? formatDailyNetPart(summary.cop_net, "COP", fmt)
                          : null;
                      const usdPart =
                        summary?.usd_net != null
                          ? formatDailyNetPart(summary.usd_net, "USD", fmt)
                          : null;
                      const { dateLabel, weekdayLabel } = formatStatementDateParts(
                        group.date,
                        language,
                      );

                      return (
                        <section
                          key={group.date}
                          data-testid={`statement-group-${group.date}`}
                          className="overflow-hidden rounded-3xl bg-surface"
                        >
                          {/* Elevated Tonal Day Header Strip + Right-Aligned Tinted Daily Net Pills */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-2/45 px-4 py-2.5 sm:px-5">
                            <h3 className="flex items-baseline gap-1.5 uppercase tabular-nums">
                              <span className="text-xs font-semibold tracking-wider text-ink/90">
                                {dateLabel}
                              </span>
                              {weekdayLabel && (
                                <span className="text-[11px] font-medium tracking-wider text-muted/75">
                                  · {weekdayLabel}
                                </span>
                              )}
                            </h3>
                            {(copPart || usdPart) && (
                              <div
                                data-testid={`daily-net-${group.date}`}
                                className="flex items-center gap-1.5 tabular-nums"
                              >
                                <span className="text-[11px] font-medium text-muted/75">
                                  {t("txn.dailyNet")}
                                </span>
                                {copPart && (
                                  <span
                                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${copPart.pillClass}`}
                                  >
                                    {copPart.text}
                                  </span>
                                )}
                                {usdPart && (
                                  <span
                                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${usdPart.pillClass}`}
                                  >
                                    {usdPart.text}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="divide-y divide-hairline">
                            {group.items.map((txn) => {
                              const signed = signedAmountDisplay(txn, fmt.money);
                              const badge = getCategoryIconBadge(
                                txn.category,
                                txn.transaction_type,
                              );
                              const Icon = badge.icon;
                              const isSelected = selectedTxn?.id === txn.id;
                              const localizedType = t(TYPE_KEY_MAP[txn.transaction_type]);
                              const primaryTitle = txn.description || txn.category || localizedType;

                              const routeLabel =
                                txn.from_account_name && txn.to_account_name
                                  ? `${txn.from_account_name} → ${txn.to_account_name}`
                                  : (txn.from_account_name ?? txn.to_account_name ?? "");

                              const isTransferLike =
                                txn.transaction_type === "Transfer" ||
                                txn.transaction_type === "Lend" ||
                                txn.transaction_type === "Return";

                              const subtextParts: string[] = [];
                              if (isTransferLike) {
                                subtextParts.push(localizedType);
                                if (routeLabel) subtextParts.push(routeLabel);
                              } else {
                                if (txn.category) subtextParts.push(txn.category);
                                if (routeLabel) subtextParts.push(routeLabel);
                              }

                              return (
                                <button
                                  key={txn.id}
                                  type="button"
                                  data-testid={`statement-row-${txn.id}`}
                                  data-selected={isSelected ? "true" : "false"}
                                  aria-current={isSelected ? "true" : undefined}
                                  onClick={() => {
                                    setSelectedTxnId(txn.id);
                                    if (isBelowLg) {
                                      setMobileReceiptOpen(true);
                                    }
                                  }}
                                  className={`relative flex w-full items-center gap-3 px-4 py-3 text-left transition duration-150 active:scale-[0.985] sm:px-5 ${
                                    isSelected
                                      ? "lg:bg-surface-2 hover:bg-surface-2/80"
                                      : "hover:bg-surface-hover/55"
                                  }`}
                                >
                                  {/* Inset rounded vertical accent bar on desktop selected row */}
                                  {isSelected && (
                                    <span
                                      aria-hidden="true"
                                      className="hidden lg:block absolute top-2.5 bottom-2.5 left-1.5 w-1 rounded-full bg-accent"
                                    />
                                  )}

                                  {/* Leading Tinted Category/Type Icon Badge */}
                                  <span
                                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badge.bgClass} ${badge.textClass}`}
                                  >
                                    <Icon className="h-4 w-4 stroke-[1.85]" />
                                  </span>

                                  {/* Flipped Human-First Hierarchy */}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate text-sm font-medium text-ink">
                                        {primaryTitle}
                                      </span>
                                      {txn.currency === "USD" && !txn.fx_rate && (
                                        <span className="shrink-0 rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
                                          Floating
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted">
                                      {subtextParts.map((part, pIdx) => (
                                        <span
                                          key={`${txn.id}-sub-${pIdx}`}
                                          className="inline-flex items-center gap-1.5 truncate"
                                        >
                                          {pIdx > 0 && <span className="text-subtle">·</span>}
                                          <span className="truncate">{part}</span>
                                        </span>
                                      ))}
                                      {txn.goal_name && (
                                        <span className="inline-flex rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                                          {txn.goal_name}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Right-Aligned Amount (+ muted COP equiv on USD only) */}
                                  <div className="flex shrink-0 flex-col items-end">
                                    <span
                                      className={`text-sm font-semibold tabular-nums ${signed.toneClass}`}
                                    >
                                      <MoneyDisplay value={signed.text} />
                                    </span>
                                    {txn.currency === "USD" && (
                                      <span className="mt-0.5 text-[11px] text-muted tabular-nums">
                                        {fmt.cop(txn.cop_equivalent)}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}

                    {/* Statement Pagination */}
                    {totalCount > 0 && (
                      <div className="flex items-center justify-between rounded-3xl bg-surface px-4 py-3 text-xs text-muted sm:px-5">
                        <span className="tabular-nums">
                          {pageStart}–{pageEnd} of {totalCount}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={offset === 0}
                            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                            className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1.5 transition hover:bg-surface-3 active:scale-[0.97] disabled:opacity-40"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Prev
                          </button>
                          <button
                            type="button"
                            disabled={!data?.next}
                            onClick={() => setOffset(offset + PAGE_SIZE)}
                            className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1.5 transition hover:bg-surface-3 active:scale-[0.97] disabled:opacity-40"
                          >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right (40% on lg+) — Sticky Private-Banking Receipt Inspector */}
              <div className="hidden lg:block lg:sticky lg:top-6">
                <TransactionReceiptCard
                  transaction={selectedTxn}
                  isOffline={isOffline}
                  onEdit={(txn) => {
                    setEditingTxn(txn);
                    setFormOpen(true);
                  }}
                  onDelete={(txn) => openDeleteModal(txn)}
                />
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl bg-surface">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-2/60 text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                      <th className="px-4 py-3 text-left">Date</th>
                      <th className="px-3 py-3 text-left">Type</th>
                      <th className="px-3 py-3 text-left">Accounts</th>
                      <th className="px-3 py-3 text-left">Category / Description</th>
                      <th className="px-3 py-3 text-left">Goal</th>
                      <th className="px-3 py-3 text-right">Amount</th>
                      <th className="px-3 py-3 text-right">FX Rate</th>
                      <th className="px-3 py-3 text-right">COP Equiv.</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {txnsQuery.isLoading && (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-muted">
                          Loading transactions...
                        </td>
                      </tr>
                    )}

                    {!txnsQuery.isLoading && results.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-subtle">
                          No transactions match the current filters.
                        </td>
                      </tr>
                    )}

                    {results.map((txn) => {
                      const signed = signedAmountDisplay(txn, fmt.money);
                      const badge = getCategoryIconBadge(txn.category, txn.transaction_type);
                      const Icon = badge.icon;
                      return (
                        <tr key={txn.id} className="transition hover:bg-surface-hover/50">
                          <td className="whitespace-nowrap px-4 py-3 text-muted tabular-nums">
                            {fmt.date(txn.date)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                TYPE_BADGE[txn.transaction_type] ?? "bg-surface-2 text-muted"
                              }`}
                            >
                              {txn.transaction_type}
                            </span>
                            {txn.transfer_id && (
                              <span className="ml-1.5 text-[10px] text-subtle">
                                {txn.transfer_id}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-ink/90">
                            {txn.from_account_name && txn.to_account_name
                              ? `${txn.from_account_name} → ${txn.to_account_name}`
                              : (txn.from_account_name ?? txn.to_account_name ?? "—")}
                          </td>
                          <td className="max-w-xs px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${badge.bgClass} ${badge.textClass}`}
                              >
                                <Icon className="h-3.5 w-3.5 stroke-[1.85]" />
                              </span>
                              <div className="min-w-0">
                                <div className="truncate font-medium text-ink">
                                  {txn.category || "—"}
                                </div>
                                {txn.description && (
                                  <div className="truncate text-[11px] text-muted">
                                    {txn.description}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-muted">
                            {txn.goal_name ?? "—"}
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums ${signed.toneClass}`}
                          >
                            <MoneyDisplay value={signed.text} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                            {txn.currency === "USD" ? (
                              txn.fx_rate ? (
                                <span className="text-muted" title="Locked FX rate">
                                  {fmt.fxRate(txn.fx_rate)}
                                </span>
                              ) : (
                                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
                                  Floating
                                </span>
                              )
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-muted tabular-nums">
                            {fmt.cop(txn.cop_equivalent)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isOffline}
                                title={isOffline ? "Available when online" : "Edit transaction"}
                                onClick={() => {
                                  setEditingTxn(txn);
                                  setFormOpen(true);
                                }}
                                aria-label={`Edit transaction ${txn.id}`}
                                className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isOffline}
                                title={isOffline ? "Available when online" : "Delete transaction"}
                                onClick={() => openDeleteModal(txn)}
                                aria-label={`Delete transaction ${txn.id}`}
                                className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-expense active:scale-[0.94] disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between border-t border-hairline px-4 py-3 text-xs text-muted">
                <span className="tabular-nums">
                  Showing {pageStart}–{pageEnd} of {totalCount}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1.5 transition hover:bg-surface-3 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={!data?.next}
                    onClick={() => setOffset(offset + PAGE_SIZE)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1.5 transition hover:bg-surface-3 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Mobile & Tablet Portrait (<lg) Bottom-Sheet Receipt Inspector */}
          {mobileReceiptPresence.mounted && selectedTxn && (
            <ModalPortal>
              <div
                className={`fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4 ${
                  mobileReceiptPresence.state === "exiting" ? "pointer-events-none" : ""
                }`}
                role="dialog"
                aria-modal="true"
                aria-label={t("txn.receipt.eyebrow")}
              >
                <div
                  aria-hidden="true"
                  onClick={() => setMobileReceiptOpen(false)}
                  className={`fixed inset-0 bg-black/65 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
                    mobileReceiptPresence.state === "open" ? "opacity-100" : "opacity-0"
                  }`}
                />
                <div
                  className={`relative z-10 w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                    mobileReceiptPresence.state === "open"
                      ? "translate-y-0 opacity-100 sm:scale-100"
                      : "translate-y-8 opacity-0 sm:translate-y-0 sm:scale-[0.96]"
                  }`}
                >
                  <TransactionReceiptCard
                    transaction={selectedTxn}
                    isOffline={isOffline}
                    onClose={() => setMobileReceiptOpen(false)}
                    onEdit={(txn) => {
                      setMobileReceiptOpen(false);
                      setEditingTxn(txn);
                      setFormOpen(true);
                    }}
                    onDelete={(txn) => {
                      setMobileReceiptOpen(false);
                      openDeleteModal(txn);
                    }}
                  />
                </div>
              </div>
            </ModalPortal>
          )}

          {/* Create / Edit Modal */}
          <TransactionFormModal
            open={formOpen}
            onClose={() => {
              setFormOpen(false);
            }}
            accounts={accountsQuery.data ?? []}
            goals={goalsQuery.data ?? []}
            categories={categoriesQuery.data ?? { expense: [], income: [] }}
            liveFxRate={fxQuery.data?.rate ?? null}
            editing={editingTxn}
            isSubmitting={createMutation.isPending || updateMutation.isPending}
            isOffline={isOffline}
            onDelete={
              editingTxn
                ? () => {
                    const target = editingTxn;
                    setFormOpen(false);
                    openDeleteModal(target);
                  }
                : undefined
            }
            onSubmit={async (payload) => {
              if (editingTxn) {
                await updateMutation.mutateAsync({ id: editingTxn.id, payload });
              } else {
                await createMutation.mutateAsync(payload);
              }
            }}
          />

          {/* FX Transfer Modal */}
          <FxTransferModal
            open={fxModalOpen}
            onClose={() => setFxModalOpen(false)}
            accounts={accountsQuery.data ?? []}
            goals={goalsQuery.data ?? []}
            liveFxRate={fxQuery.data?.rate ?? null}
            isSubmitting={fxTransferMutation.isPending}
            onSubmit={async (payload) => {
              await fxTransferMutation.mutateAsync(payload);
            }}
          />

          {/* Delete Confirmation Modal */}
          {deletePresence.mounted && activeDeleteTarget && (
            <ModalPortal>
              <div
                className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
                  deletePresence.state === "exiting" ? "pointer-events-none" : ""
                }`}
                role="dialog"
                aria-modal="true"
              >
                <div
                  aria-hidden="true"
                  onClick={() => setDeleteTarget(null)}
                  className={`fixed inset-0 bg-black/65 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
                    deletePresence.state === "open" ? "opacity-100" : "opacity-0"
                  }`}
                />
                <div
                  className={`relative z-10 w-full max-w-sm rounded-3xl border border-hairline-strong bg-surface p-6 shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                    deletePresence.state === "open"
                      ? "scale-100 opacity-100"
                      : "scale-[0.96] opacity-0"
                  }`}
                >
                  <h3 className="text-sm font-semibold text-ink">Delete Transaction?</h3>
                  <p className="mt-2 text-xs text-muted">
                    Delete {activeDeleteTarget.transaction_type} of{" "}
                    <strong className="text-ink tabular-nums">
                      {fmt.money(activeDeleteTarget.amount, activeDeleteTarget.currency)}
                    </strong>{" "}
                    on {fmt.date(activeDeleteTarget.date)}?
                  </p>
                  <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(null)}
                      className="rounded-xl bg-surface-2 px-3.5 py-2 text-xs text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
                    >
                      Cancel
                    </button>
                    {activeDeleteTarget.transfer_id && (
                      <button
                        type="button"
                        disabled={deleteMutation.isPending}
                        onClick={() =>
                          deleteMutation.mutate({ id: activeDeleteTarget.id, deleteLinked: true })
                        }
                        className="rounded-xl bg-expense px-3.5 py-2 text-xs font-medium text-white transition hover:opacity-90 active:scale-[0.97]"
                      >
                        Delete Linked Pair ({activeDeleteTarget.transfer_id})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={deleteMutation.isPending}
                      onClick={() =>
                        deleteMutation.mutate({ id: activeDeleteTarget.id, deleteLinked: false })
                      }
                      className="rounded-xl bg-expense px-3.5 py-2 text-xs font-medium text-white transition hover:opacity-90 active:scale-[0.97]"
                    >
                      Delete Row
                    </button>
                  </div>
                </div>
              </div>
            </ModalPortal>
          )}
        </>
      )}
    </div>
  );
}
