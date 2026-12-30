import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutList, Pencil, Plus, Trash2, WalletCards, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence } from "../../components/motion";
import {
  countAccountsByFilter,
  isObligationAccount,
  matchesAccountFilter,
  type AccountFilter,
} from "../../lib/accountCardStyles";
import { api, ApiError } from "../../lib/api";
import { useFormatters } from "../../lib/appSettings";
import { getAccountTypeIconBadge } from "../../lib/categoryIcons";
import { useT, type TranslationKey } from "../../lib/i18n";
import { isNegativeMoney } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { Account, AccountType, AccountWritePayload, Currency } from "../../lib/types";
import { useIsMobile } from "../../lib/useIsMobile";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { ObligationSlip, WalletGalleryCard, WalletStackCard } from "./AccountWalletCard";

const ACCOUNT_TYPES: AccountType[] = [
  "Bank",
  "Savings",
  "CDT",
  "Cash",
  "Receivable",
  "Credit Card",
  "Liability",
];

type AccountsViewMode = "wallet" | "list";

const ACCOUNTS_VIEW_STORAGE_KEY = "ft:accountsView";
const COMPACT_WALLET_QUERY = "(max-width: 1023px)";

const FILTER_OPTIONS: { value: AccountFilter; labelKey: TranslationKey }[] = [
  { value: "all", labelKey: "acc.filter.all" },
  { value: "liquid", labelKey: "acc.filter.liquid" },
  { value: "usd", labelKey: "acc.filter.usd" },
  { value: "vaults", labelKey: "acc.filter.vaults" },
];

function readInitialViewMode(): AccountsViewMode {
  if (typeof window === "undefined") return "wallet";
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_VIEW_STORAGE_KEY);
    return raw === "list" ? "list" : "wallet";
  } catch {
    return "wallet";
  }
}

function writeViewMode(mode: AccountsViewMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACCOUNTS_VIEW_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function useIsCompactWallet(): boolean {
  const getMatches = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(COMPACT_WALLET_QUERY).matches;
  };

  const [isCompact, setIsCompact] = useState<boolean>(getMatches);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia(COMPACT_WALLET_QUERY);
    setIsCompact(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setIsCompact(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isCompact;
}

export function AccountsPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const isMobile = useIsMobile();
  const isCompactWallet = useIsCompactWallet();
  const fmt = useFormatters();
  const t = useT();

  const [viewMode, setViewMode] = useState<AccountsViewMode>(readInitialViewMode);
  const [activeFilter, setActiveFilter] = useState<AccountFilter>("all");
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const modalPresence = useAnimatedPresence(modalOpen, 220);
  const [editing, setEditing] = useState<Account | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("Bank");
  const [currency, setCurrency] = useState<Currency>("COP");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [isAvailable, setIsAvailable] = useState(true);
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => api.listAccounts(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: AccountWritePayload) => api.createAccount(payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<AccountWritePayload> }) =>
      api.updateAccount(id, payload),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteAccount(id),
    onSuccess: () => {
      setActionError(null);
      setExpandedId(null);
      return invalidateFinanceData(queryClient);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setActionError(err.detail);
      } else {
        setActionError("Unable to delete account.");
      }
    },
  });

  const handleSelectView = (mode: AccountsViewMode) => {
    setViewMode(mode);
    writeViewMode(mode);
  };

  const handleSelectFilter = (next: AccountFilter) => {
    setActiveFilter(next);
    setExpandedId(null);
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setAccountType("Bank");
    setCurrency("COP");
    setOpeningBalance("0.00");
    setIsAvailable(true);
    setIncludeInNetWorth(true);
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (acc: Account) => {
    setEditing(acc);
    setName(acc.name);
    setAccountType(acc.account_type);
    setCurrency(acc.currency);
    setOpeningBalance(acc.opening_balance);
    setIsAvailable(acc.is_available);
    setIncludeInNetWorth(acc.include_in_net_worth);
    setIsActive(acc.is_active);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: AccountWritePayload = {
      name: name.trim(),
      account_type: accountType,
      currency,
      opening_balance: openingBalance.trim() || "0.00",
      is_available: isAvailable,
      include_in_net_worth: includeInNetWorth,
      is_active: isActive,
    };

    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.detail);
      } else {
        setFormError("Failed to save account.");
      }
    }
  };

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const filterCounts = useMemo(() => countAccountsByFilter(accounts), [accounts]);
  const filteredAccounts = useMemo(
    () => accounts.filter((acc) => matchesAccountFilter(acc, activeFilter)),
    [accounts, activeFilter],
  );
  const walletAccounts = useMemo(
    () => filteredAccounts.filter((acc) => !isObligationAccount(acc)),
    [filteredAccounts],
  );
  const obligationAccounts = useMemo(
    () => filteredAccounts.filter((acc) => isObligationAccount(acc)),
    [filteredAccounts],
  );

  // Guard against a previously expanded card being hidden by data updates or filters
  const effectiveExpandedId = walletAccounts.some((acc) => acc.id === expandedId)
    ? expandedId
    : null;

  return (
    <div className="space-y-5">
      {/* Top Control Strip: Filter Pills (counts only) + Wallet/List Segmented Toggle + New Account */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Account filters"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectFilter(opt.value)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-[background-color,color,transform] active:scale-[0.97] ${
                  active
                    ? "glass-segment-active border-black/10 dark:border-white/14"
                    : "glass-segment-track text-muted hover:text-ink"
                }`}
              >
                <span>{t(opt.labelKey)}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                    active
                      ? "bg-black/8 text-ink dark:bg-white/12 dark:text-ink"
                      : "bg-black/5 text-subtle dark:bg-white/[0.06]"
                  }`}
                >
                  {filterCounts[opt.value]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Accounts view mode"
            className="glass-segment-track inline-flex items-center rounded-full p-0.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === "wallet"}
              onClick={() => handleSelectView("wallet")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "wallet" ? "glass-segment-active" : "text-muted hover:text-ink"
              }`}
            >
              <WalletCards className="h-3.5 w-3.5" />
              <span>{t("acc.view.wallet")}</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => handleSelectView("list")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "list" ? "glass-segment-active" : "text-muted hover:text-ink"
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
              <span>{t("acc.view.list")}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? t("common.offlineDisabled") : t("acc.newAccount")}
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("acc.newAccount")}
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-expense/30 bg-expense-soft px-4 py-2.5 text-xs text-expense"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content: Wallet Mode OR List Mode */}
      {viewMode === "wallet" ? (
        accountsQuery.isLoading ? (
          <div className="glass-surface rounded-2xl px-4 py-10 text-center text-xs text-muted">
            {t("acc.loading")}
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="glass-surface rounded-2xl px-4 py-10 text-center text-xs text-muted">
            {t("acc.emptyFilter")}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Physical Wallet Deck (<lg) OR Tactile Card Gallery (lg+) */}
            {walletAccounts.length > 0 &&
              (isCompactWallet ? (
                <section aria-label={t("acc.section.wallet")} className="mx-auto max-w-lg pb-1">
                  {walletAccounts.map((acc, idx) => {
                    const isExpanded = effectiveExpandedId === acc.id;
                    const prevAcc = idx > 0 ? walletAccounts[idx - 1] : null;
                    const prevIsExpanded = prevAcc !== null && effectiveExpandedId === prevAcc.id;
                    return (
                      <WalletStackCard
                        key={acc.id}
                        account={acc}
                        index={idx}
                        isExpanded={isExpanded}
                        prevIsExpanded={prevIsExpanded}
                        onToggle={() => setExpandedId(isExpanded ? null : acc.id)}
                        isOffline={isOffline}
                        onEdit={openEdit}
                        onDelete={(id) => deleteMutation.mutate(id)}
                        fmt={fmt}
                        t={t}
                      />
                    );
                  })}
                </section>
              ) : (
                <section
                  aria-label={t("acc.section.wallet")}
                  className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
                >
                  {walletAccounts.map((acc) => (
                    <WalletGalleryCard
                      key={acc.id}
                      account={acc}
                      isOffline={isOffline}
                      onEdit={openEdit}
                      onDelete={(id) => deleteMutation.mutate(id)}
                      fmt={fmt}
                      t={t}
                    />
                  ))}
                </section>
              ))}

            {/* Dedicated IOUs & Obligations Section (Receivables & Liabilities) */}
            {obligationAccounts.length > 0 && (
              <section aria-labelledby="obligations-heading" className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2
                    id="obligations-heading"
                    className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase"
                  >
                    {t("acc.section.obligations")}
                  </h2>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-subtle tabular-nums">
                    {obligationAccounts.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                  {obligationAccounts.map((acc) => (
                    <ObligationSlip
                      key={acc.id}
                      account={acc}
                      isOffline={isOffline}
                      onEdit={openEdit}
                      onDelete={(id) => deleteMutation.mutate(id)}
                      fmt={fmt}
                      t={t}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )
      ) : isMobile ? (
        /* List Mode — Compact Stacked Mobile List (< md) */
        <div className="space-y-2.5">
          {accountsQuery.isLoading && (
            <div className="glass-surface rounded-2xl px-4 py-8 text-center text-xs text-muted">
              {t("acc.loading")}
            </div>
          )}

          {!accountsQuery.isLoading && filteredAccounts.length === 0 && (
            <div className="glass-surface rounded-2xl px-4 py-8 text-center text-xs text-muted">
              {t("acc.emptyFilter")}
            </div>
          )}

          {filteredAccounts.map((acc) => {
            const neg = isNegativeMoney(acc.current_balance);
            const badge = getAccountTypeIconBadge(acc.account_type);
            const Icon = badge.icon;
            return (
              <div
                key={acc.id}
                className={`glass-surface rounded-2xl p-4 transition-transform duration-150 active:scale-[0.99] ${
                  acc.is_active ? "" : "opacity-65"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badge.bgClass} ${badge.textClass}`}
                    >
                      <Icon className="h-4 w-4 stroke-[1.85]" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-ink">{acc.name}</span>
                        {!acc.is_active && (
                          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted">
                            {t("acc.archived")}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                        <span>{acc.account_type}</span>
                        <span className="text-subtle">·</span>
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                            acc.currency === "USD"
                              ? "bg-info-soft text-info"
                              : "bg-positive-soft text-positive"
                          }`}
                        >
                          {acc.currency}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div
                      className={`text-sm font-semibold tabular-nums ${
                        neg ? "text-expense" : "text-ink"
                      }`}
                    >
                      {fmt.money(acc.current_balance, acc.currency)}
                    </div>
                    <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-muted">
                      {acc.is_available && (
                        <span className="rounded-full bg-positive-soft px-2 py-0.5 font-medium text-positive">
                          {t("acc.liquid")}
                        </span>
                      )}
                      {acc.include_in_net_worth && (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-muted">
                          {t("acc.netWorth")}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5 text-[11px] text-subtle">
                  <span className="tabular-nums">
                    {t("acc.opening")}: {fmt.money(acc.opening_balance, acc.currency)}
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => openEdit(acc)}
                      aria-label={`Edit account ${acc.name}`}
                      className="rounded-full p-1.5 text-muted hover:bg-surface-hover hover:text-accent disabled:opacity-35"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => deleteMutation.mutate(acc.id)}
                      aria-label={`Delete account ${acc.name}`}
                      className="rounded-full p-1.5 text-muted hover:bg-surface-hover hover:text-expense disabled:opacity-35"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List Mode — Desktop Tonal Table (md+) */
        <div className="glass-surface overflow-hidden rounded-3xl">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-2/60 text-[10px] font-medium tracking-[0.1em] text-muted uppercase">
                  <th className="px-4 py-3 text-left">Account</th>
                  <th className="px-3 py-3 text-left">Type</th>
                  <th className="px-3 py-3 text-center">Currency</th>
                  <th className="px-3 py-3 text-center">Available?</th>
                  <th className="px-3 py-3 text-center">Net Worth?</th>
                  <th className="px-3 py-3 text-right">Opening Balance</th>
                  <th className="px-3 py-3 text-right">Current Balance</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {accountsQuery.isLoading && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-muted">
                      {t("acc.loading")}
                    </td>
                  </tr>
                )}

                {!accountsQuery.isLoading && filteredAccounts.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-muted">
                      {t("acc.emptyFilter")}
                    </td>
                  </tr>
                )}

                {filteredAccounts.map((acc) => {
                  const neg = isNegativeMoney(acc.current_balance);
                  const badge = getAccountTypeIconBadge(acc.account_type);
                  const Icon = badge.icon;
                  return (
                    <tr
                      key={acc.id}
                      className={`transition-colors hover:bg-surface-hover/50 ${
                        acc.is_active ? "text-ink" : "text-subtle"
                      }`}
                    >
                      <td className="px-4 py-3 font-medium">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${badge.bgClass} ${badge.textClass}`}
                          >
                            <Icon className="h-3.5 w-3.5 stroke-[1.85]" />
                          </span>
                          <span>{acc.name}</span>
                          {!acc.is_active && (
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted">
                              {t("acc.archived")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-muted">{acc.account_type}</td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            acc.currency === "USD"
                              ? "bg-info-soft text-info"
                              : "bg-positive-soft text-positive"
                          }`}
                        >
                          {acc.currency}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={acc.is_available ? "font-medium text-positive" : "text-subtle"}
                        >
                          {acc.is_available ? "Yes" : "No"}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span
                          className={
                            acc.include_in_net_worth ? "font-medium text-positive" : "text-subtle"
                          }
                        >
                          {acc.include_in_net_worth ? "Yes" : "No"}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right text-muted tabular-nums">
                        {fmt.money(acc.opening_balance, acc.currency)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold tabular-nums ${
                          neg ? "text-expense" : "text-ink"
                        }`}
                      >
                        {fmt.money(acc.current_balance, acc.currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isOffline}
                            title={isOffline ? t("common.offlineDisabled") : "Edit account"}
                            onClick={() => openEdit(acc)}
                            aria-label={`Edit account ${acc.name}`}
                            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-accent disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isOffline}
                            title={isOffline ? t("common.offlineDisabled") : "Delete account"}
                            onClick={() => deleteMutation.mutate(acc.id)}
                            aria-label={`Delete account ${acc.name}`}
                            className="rounded-full p-1.5 text-muted transition hover:bg-surface-hover hover:text-expense disabled:cursor-not-allowed disabled:opacity-35"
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
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalPresence.mounted && (
        <ModalPortal>
          <div
            className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
              modalPresence.state === "exiting" ? "pointer-events-none" : ""
            }`}
            role="dialog"
            aria-modal="true"
          >
            <div
              aria-hidden="true"
              onClick={() => setModalOpen(false)}
              className={`fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
                modalPresence.state === "open" ? "opacity-100" : "opacity-0"
              }`}
            />
            <div
              className={`glass-modal relative z-10 w-full max-w-md rounded-3xl p-6 transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
                modalPresence.state === "open" ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
              }`}
            >
              <div className="flex items-center justify-between border-b border-hairline pb-3">
                <h2 className="text-base font-semibold text-ink">
                  {editing ? "Edit Account" : "New Account"}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close account modal"
                  className="rounded-lg p-1 text-muted hover:bg-surface-hover hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
                <div>
                  <label className="mb-1 block text-muted" htmlFor="acc-name">
                    Account Name
                  </label>
                  <input
                    id="acc-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-muted" htmlFor="acc-type">
                      Type
                    </label>
                    <select
                      id="acc-type"
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as AccountType)}
                      className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                    >
                      {ACCOUNT_TYPES.map((typeOption) => (
                        <option key={typeOption} value={typeOption}>
                          {typeOption}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-muted" htmlFor="acc-currency">
                      Currency
                    </label>
                    <select
                      id="acc-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as Currency)}
                      className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                    >
                      <option value="COP">COP</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-muted" htmlFor="acc-opening">
                    Opening Balance
                  </label>
                  <input
                    id="acc-opening"
                    type="text"
                    inputMode="decimal"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={isAvailable}
                      onChange={(e) => setIsAvailable(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Count in Available COP</span>
                  </label>
                  <label className="flex items-center gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={includeInNetWorth}
                      onChange={(e) => setIncludeInNetWorth(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Include in Net Worth</span>
                  </label>
                  <label className="flex items-center gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>Active account</span>
                  </label>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
                  >
                    {formError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-hairline-strong px-4 py-2 text-xs text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={createMutation.isPending || updateMutation.isPending}
                    className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50"
                  >
                    {editing ? "Save Changes" : "Create Account"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
