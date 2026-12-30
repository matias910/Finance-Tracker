import { type FormEvent, useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Check, Lock, X } from "lucide-react";

import {
  Collapsible,
  ModalPortal,
  useAnimatedPresence,
  type PresenceState,
} from "../../components/motion";
import { ApiError } from "../../lib/api";
import {
  getLastFromAccountId,
  getLastToAccountId,
  setLastFromAccountId,
  setLastToAccountId,
} from "../../lib/preferences";
import type {
  Account,
  Currency,
  FxTransferPayload,
  GoalMetrics,
  TransactionCategories,
  TransactionType,
  TransactionWritePayload,
} from "../../lib/types";

export type QuickLogMode = TransactionType | "FxTransfer";

interface QuickLogDrawerProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  goals: GoalMetrics[];
  categories: TransactionCategories;
  liveFxRate: string | null;
  onCreateTransaction: (payload: TransactionWritePayload) => Promise<void>;
  onCreateFxTransfer: (payload: FxTransferPayload) => Promise<void>;
  isSubmitting: boolean;
  isOffline?: boolean;
  sessionKey?: number;
  initialGoalId?: number | null;
  initialType?: QuickLogMode;
}

const MODE_OPTIONS: { value: QuickLogMode; label: string }[] = [
  { value: "Expense", label: "Expense" },
  { value: "Income", label: "Income" },
  { value: "Transfer", label: "Transfer" },
  { value: "Lend", label: "Lend" },
  { value: "Return", label: "Return" },
  { value: "FxTransfer", label: "FX Transfer" },
];

function localIsoDate(daysOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function resolveDefaultAccount(accounts: Account[], preferredId: number | null): Account | null {
  if (preferredId !== null) {
    const remembered = accounts.find((a) => a.id === preferredId && a.is_active);
    if (remembered) return remembered;
  }
  const availableCop = accounts.find((a) => a.is_active && a.currency === "COP" && a.is_available);
  if (availableCop) return availableCop;
  const anyActive = accounts.find((a) => a.is_active);
  return anyActive ?? accounts[0] ?? null;
}

function resolveOppositeCurrencyAccount(
  accounts: Account[],
  fromAcc: Account | null,
): Account | null {
  if (!fromAcc) return null;
  const targetCurrency: Currency = fromAcc.currency === "COP" ? "USD" : "COP";
  return (
    accounts.find((a) => a.is_active && a.currency === targetCurrency && a.id !== fromAcc.id) ??
    accounts.find((a) => a.currency === targetCurrency && a.id !== fromAcc.id) ??
    null
  );
}

export function QuickLogDrawer(props: QuickLogDrawerProps) {
  const { mounted, state } = useAnimatedPresence(props.open, 220);
  const { open, onClose } = props;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <ModalPortal>
      <QuickLogDrawerContent key={props.sessionKey ?? 0} {...props} presenceState={state} />
    </ModalPortal>
  );
}

function resolveAccountForCurrency(
  accounts: Account[],
  preferredCurrency: Currency | null,
  preferredId: number | null,
  excludeId?: number | null,
): Account | null {
  const pool = excludeId != null ? accounts.filter((a) => a.id !== excludeId) : accounts;
  if (preferredCurrency) {
    const currencyPool = pool.filter((a) => a.currency === preferredCurrency);
    if (currencyPool.length > 0) {
      if (preferredId !== null) {
        const remembered = currencyPool.find((a) => a.id === preferredId && a.is_active);
        if (remembered) return remembered;
      }
      const available = currencyPool.find((a) => a.is_active && a.is_available);
      if (available) return available;
      const anyActive = currencyPool.find((a) => a.is_active);
      return anyActive ?? currencyPool[0] ?? null;
    }
  }
  return resolveDefaultAccount(pool, preferredId);
}

function QuickLogDrawerContent({
  onClose,
  accounts,
  goals,
  categories,
  liveFxRate,
  onCreateTransaction,
  onCreateFxTransfer,
  isSubmitting,
  isOffline = false,
  initialGoalId = null,
  initialType = "Expense",
  presenceState,
}: QuickLogDrawerProps & { presenceState: PresenceState }) {
  const activeAccounts = useMemo(() => {
    const active = accounts.filter((a) => a.is_active);
    return active.length > 0 ? active : accounts;
  }, [accounts]);

  const initialGoal = useMemo(
    () => (initialGoalId != null ? (goals.find((g) => g.id === initialGoalId) ?? null) : null),
    [goals, initialGoalId],
  );
  const preferredCurrency = initialGoal?.currency ?? null;

  const initialFrom = useMemo(
    () =>
      preferredCurrency
        ? resolveAccountForCurrency(activeAccounts, preferredCurrency, getLastFromAccountId())
        : resolveDefaultAccount(activeAccounts, getLastFromAccountId()),
    [activeAccounts, preferredCurrency],
  );
  const initialTo = useMemo(
    () =>
      preferredCurrency
        ? resolveAccountForCurrency(
            activeAccounts,
            preferredCurrency,
            getLastToAccountId(),
            initialFrom?.id ?? null,
          )
        : resolveDefaultAccount(activeAccounts, getLastToAccountId()),
    [activeAccounts, preferredCurrency, initialFrom],
  );

  const resolvedInitialCurrency: Currency = initialFrom?.currency ?? preferredCurrency ?? "COP";

  const [mode, setMode] = useState<QuickLogMode>(() => initialType);
  const [date, setDate] = useState<string>(() => localIsoDate(0));
  const [fromAccountId, setFromAccountId] = useState<string>(() =>
    initialFrom ? String(initialFrom.id) : "",
  );
  const [toAccountId, setToAccountId] = useState<string>(() =>
    initialTo && initialTo.id !== initialFrom?.id ? String(initialTo.id) : "",
  );
  const [currency, setCurrency] = useState<Currency>(() => resolvedInitialCurrency);
  const [amount, setAmount] = useState<string>("");
  const [fxRate, setFxRate] = useState<string>(() =>
    resolvedInitialCurrency === "USD" && liveFxRate ? liveFxRate : "",
  );
  const [category, setCategory] = useState<string>("");
  const [goalId, setGoalId] = useState<string>(() =>
    initialGoalId != null ? String(initialGoalId) : "",
  );
  const [description, setDescription] = useState<string>("");

  // FX Transfer specific fields
  const [fxFromAmount, setFxFromAmount] = useState<string>("");
  const [fxToAmount, setFxToAmount] = useState<string>("");

  const [error, setError] = useState<string | null>(null);

  const isVisible = presenceState === "open";
  const today = localIsoDate(0);
  const yesterday = localIsoDate(-1);

  const isFxMode = mode === "FxTransfer";
  const needsFrom = !isFxMode && mode !== "Income";
  const needsTo = !isFxMode && mode !== "Expense";
  const isTwoAccountStandard = needsFrom && needsTo;

  const selectedFromAcc = accounts.find((a) => String(a.id) === fromAccountId) ?? null;
  const selectedToAcc = accounts.find((a) => String(a.id) === toAccountId) ?? null;

  const suggestedCategories =
    mode === "Expense" ? categories.expense : mode === "Income" ? categories.income : [];

  const syncCurrencyForAccount = (acc: Account | null) => {
    if (!acc) return;
    setCurrency(acc.currency);
    if (acc.currency === "USD") {
      if (!fxRate && liveFxRate) {
        setFxRate(liveFxRate);
      }
    } else {
      setFxRate("");
    }
  };

  const handleModeChange = (nextMode: QuickLogMode) => {
    setMode(nextMode);
    setError(null);

    if (nextMode === "FxTransfer") {
      const fromAcc = selectedFromAcc ?? initialFrom;
      const oppositeAcc = resolveOppositeCurrencyAccount(activeAccounts, fromAcc);
      if (fromAcc) setFromAccountId(String(fromAcc.id));
      if (oppositeAcc) {
        setToAccountId(String(oppositeAcc.id));
      } else if (fromAcc && String(fromAcc.id) === toAccountId) {
        setToAccountId("");
      }
      if (!fxRate && liveFxRate) {
        setFxRate(liveFxRate);
      }
      return;
    }

    if (nextMode === "Income") {
      const targetAcc = selectedToAcc ?? initialTo ?? initialFrom;
      if (targetAcc) {
        setToAccountId(String(targetAcc.id));
        syncCurrencyForAccount(targetAcc);
      }
      return;
    }

    if (nextMode === "Expense") {
      const sourceAcc = selectedFromAcc ?? initialFrom;
      if (sourceAcc) {
        setFromAccountId(String(sourceAcc.id));
        syncCurrencyForAccount(sourceAcc);
      }
      return;
    }

    // Transfer / Lend / Return: never pre-fill identical From and To accounts
    const sourceAcc = selectedFromAcc ?? initialFrom;
    if (sourceAcc) {
      setFromAccountId(String(sourceAcc.id));
      syncCurrencyForAccount(sourceAcc);
      if (toAccountId === String(sourceAcc.id)) {
        setToAccountId("");
      }
    }
  };

  const handleFromSelect = (idStr: string) => {
    setFromAccountId(idStr);
    const acc = accounts.find((a) => String(a.id) === idStr) ?? null;

    if (isFxMode) {
      if (acc && selectedToAcc && acc.currency === selectedToAcc.currency) {
        const opposite = resolveOppositeCurrencyAccount(activeAccounts, acc);
        setToAccountId(opposite ? String(opposite.id) : "");
      } else if (idStr && idStr === toAccountId) {
        setToAccountId("");
      }
      return;
    }

    if (isTwoAccountStandard && idStr && idStr === toAccountId) {
      setToAccountId("");
    }
    syncCurrencyForAccount(acc);
  };

  const handleToSelect = (idStr: string) => {
    setToAccountId(idStr);
    const acc = accounts.find((a) => String(a.id) === idStr) ?? null;

    if (!isFxMode && mode === "Income") {
      syncCurrencyForAccount(acc);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isOffline) {
      setError("Offline — creating transactions requires a network connection.");
      return;
    }

    if (isFxMode) {
      if (!fromAccountId || !toAccountId) {
        setError("Select both source and destination accounts.");
        return;
      }
      if (selectedFromAcc && selectedToAcc && selectedFromAcc.currency === selectedToAcc.currency) {
        setError("FX Transfer requires accounts in opposite currencies (COP and USD).");
        return;
      }
      const payload: FxTransferPayload = {
        date,
        from_account: Number(fromAccountId),
        to_account: Number(toAccountId),
        from_amount: fxFromAmount.trim(),
        to_amount: fxToAmount.trim(),
        fx_rate: fxRate.trim(),
        description: description.trim(),
        goal: goalId ? Number(goalId) : null,
      };
      try {
        await onCreateFxTransfer(payload);
        setLastFromAccountId(payload.from_account);
        setLastToAccountId(payload.to_account);
        onClose();
      } catch (err) {
        setError(err instanceof ApiError ? err.detail : "Failed to create FX transfer.");
      }
      return;
    }

    if (needsFrom && !fromAccountId) {
      setError("Select a source account.");
      return;
    }
    if (needsTo && !toAccountId) {
      setError("Select a destination account.");
      return;
    }
    if (isTwoAccountStandard && fromAccountId === toAccountId) {
      setError("Source and destination accounts must be different.");
      return;
    }

    const payload: TransactionWritePayload = {
      date,
      transaction_type: mode,
      from_account: needsFrom && fromAccountId ? Number(fromAccountId) : null,
      to_account: needsTo && toAccountId ? Number(toAccountId) : null,
      category: mode === "Expense" || mode === "Income" ? category.trim() : "",
      description: description.trim(),
      amount: amount.trim(),
      currency,
      goal: goalId ? Number(goalId) : null,
      fx_rate: currency === "USD" && fxRate.trim() ? fxRate.trim() : null,
      transfer_id: "",
    };

    try {
      await onCreateTransaction(payload);
      if (payload.from_account) setLastFromAccountId(payload.from_account);
      if (payload.to_account) setLastToAccountId(payload.to_account);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to save transaction.");
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4 ${
        presenceState === "exiting" ? "pointer-events-none" : ""
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-log-title"
    >
      {/* Backdrop scrim + click closes */}
      <button
        type="button"
        aria-label="Dismiss quick log"
        onClick={onClose}
        className={`fixed inset-0 cursor-default bg-black/75 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
          isVisible ? "opacity-100" : "opacity-0"
        }`}
      />

      <div
        className={`relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-hairline-strong bg-surface shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] sm:max-w-lg sm:rounded-3xl ${
          isVisible
            ? "translate-y-0 opacity-100 sm:scale-100"
            : "translate-y-full opacity-95 sm:translate-y-0 sm:scale-[0.96] sm:opacity-0"
        }`}
      >
        {/* Drag handle indicator (mobile) */}
        <div className="flex justify-center pt-2 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-hairline-strong" />
        </div>

        {/* Sticky Header */}
        <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5">
          <div>
            <h2 id="quick-log-title" className="text-base font-semibold text-ink">
              Quick Log
            </h2>
            <p className="text-[11px] text-muted">
              {isFxMode ? "COP ↔ USD conversion" : "New entry"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick log"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.95]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher Pills */}
        <div
          role="tablist"
          aria-label="Transaction mode"
          className="grid grid-cols-3 gap-1.5 border-b border-hairline bg-surface-2/60 px-4 py-2.5 sm:grid-cols-6"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleModeChange(opt.value)}
                className={`min-h-[36px] rounded-lg px-2 py-1.5 text-xs font-medium transition active:scale-[0.97] ${
                  active
                    ? opt.value === "Expense"
                      ? "bg-expense-soft text-expense ring-1 ring-expense/35"
                      : opt.value === "FxTransfer"
                        ? "bg-info-soft text-info ring-1 ring-info/35"
                        : "bg-accent-soft text-positive ring-1 ring-accent/35"
                    : "bg-surface text-muted hover:bg-surface-hover hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Form Body */}
        <form
          id="quick-log-form"
          onSubmit={handleSubmit}
          className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5 text-xs"
        >
          {/* Amount Hero (Standard Mode) */}
          {!isFxMode ? (
            <div key="ql-hero-standard" className="motion-subtle-fade rounded-2xl bg-surface-2 p-4">
              <div className="flex items-center justify-between">
                <label htmlFor="ql-amount" className="text-[11px] font-medium text-muted">
                  Amount
                </label>
                <div className="inline-flex rounded-md border border-hairline-strong bg-surface p-0.5 text-[11px] font-semibold">
                  {(["COP", "USD"] as Currency[]).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => {
                        setCurrency(cur);
                        if (cur === "USD" && !fxRate && liveFxRate) {
                          setFxRate(liveFxRate);
                        }
                        if (cur === "COP") {
                          setFxRate("");
                        }
                      }}
                      className={`rounded px-2 py-0.5 transition ${
                        currency === cur
                          ? cur === "USD"
                            ? "bg-info-soft text-info"
                            : "bg-accent-soft text-positive"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-lg font-semibold text-muted">
                  {currency === "USD" ? "US$" : "$"}
                </span>
                <input
                  id="ql-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-transparent text-2xl font-semibold text-ink placeholder:text-subtle tabular-nums focus:outline-none"
                />
              </div>
            </div>
          ) : (
            /* FX Transfer 2-Leg Amounts */
            <div
              key="ql-hero-fx"
              className="motion-subtle-fade space-y-3 rounded-2xl bg-surface-2 p-4"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-info">
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Linked 2-Leg Conversion</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ql-fx-from-amt" className="mb-1 block text-[11px] text-muted">
                    Outgoing ({selectedFromAcc?.currency ?? "From"})
                  </label>
                  <input
                    id="ql-fx-from-amt"
                    type="text"
                    inputMode="decimal"
                    required
                    autoFocus
                    placeholder="0.00"
                    value={fxFromAmount}
                    onChange={(e) => setFxFromAmount(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm font-semibold text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ql-fx-to-amt" className="mb-1 block text-[11px] text-muted">
                    Incoming ({selectedToAcc?.currency ?? "To"})
                  </label>
                  <input
                    id="ql-fx-to-amt"
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="0.00"
                    value={fxToAmount}
                    onChange={(e) => setFxToAmount(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm font-semibold text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Account Selectors */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(needsFrom || isFxMode) && (
              <div>
                <label htmlFor="ql-from-account" className="mb-1 block text-muted">
                  From Account
                </label>
                <select
                  id="ql-from-account"
                  required
                  value={fromAccountId}
                  onChange={(e) => handleFromSelect(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">Select account...</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(needsTo || isFxMode) && (
              <div>
                <label htmlFor="ql-to-account" className="mb-1 block text-muted">
                  To Account
                </label>
                <select
                  id="ql-to-account"
                  required
                  value={toAccountId}
                  onChange={(e) => handleToSelect(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">Select account...</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Locked FX Rate (USD standard or FX Transfer) */}
          <Collapsible open={currency === "USD" || isFxMode}>
            <div className="rounded-lg border border-info/25 bg-info-soft p-3">
              <label
                htmlFor="ql-fx-rate"
                className="mb-1 flex items-center justify-between text-[11px] font-medium text-info"
              >
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  Locked FX Rate (COP per 1 USD)
                </span>
                <span className="text-[10px] opacity-80">Locked on save</span>
              </label>
              <input
                id="ql-fx-rate"
                type="text"
                inputMode="decimal"
                required={isFxMode}
                placeholder={liveFxRate ? `Live rate (${liveFxRate})` : "e.g. 3450.00"}
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-hairline-strong bg-surface px-3 py-1.5 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>
          </Collapsible>

          {/* Quick Category Chips (Expense & Income) */}
          <Collapsible open={mode === "Expense" || mode === "Income"}>
            <div>
              <label htmlFor="ql-category" className="mb-1.5 block text-muted">
                Category
              </label>
              {suggestedCategories.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {suggestedCategories.map((cat) => {
                    const selected = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`inline-flex min-h-[32px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition active:scale-[0.97] ${
                          selected
                            ? "border-accent/40 bg-accent-soft text-positive"
                            : "border-hairline-strong bg-surface-2 text-muted hover:text-ink"
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                        {cat}
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                id="ql-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={mode === "Expense" ? "Or type custom category..." : "e.g. Salary"}
                className="min-h-[40px] w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-sm text-ink placeholder:text-subtle focus:border-accent focus:outline-none"
              />
            </div>
          </Collapsible>

          {/* Date + Quick Chips & Goal */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="ql-date" className="text-muted">
                  Date
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDate(today)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      date === today
                        ? "bg-accent-soft text-positive"
                        : "bg-surface-2 text-muted hover:text-ink"
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(yesterday)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      date === yesterday
                        ? "bg-accent-soft text-positive"
                        : "bg-surface-2 text-muted hover:text-ink"
                    }`}
                  >
                    Yesterday
                  </button>
                </div>
              </div>
              <input
                id="ql-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ql-goal" className="mb-1 block text-muted">
                Goal (optional)
              </label>
              <select
                id="ql-goal"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
              >
                <option value="">None</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.currency})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div>
            <label htmlFor="ql-description" className="mb-1 block text-muted">
              Description (optional)
            </label>
            <input
              id="ql-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Coffee, groceries, rent..."
              className="min-h-[40px] w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-sm text-ink placeholder:text-subtle focus:border-accent focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
            >
              {error}
            </div>
          )}
        </form>

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-hairline bg-surface-2/60 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-surface px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="quick-log-form"
            disabled={isSubmitting || isOffline}
            className="min-h-[44px] flex-1 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
          >
            {isSubmitting ? "Saving..." : isFxMode ? "Save Linked FX Transfer" : `Save ${mode}`}
          </button>
        </div>
      </div>
    </div>
  );
}
