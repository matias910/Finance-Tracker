import { type FormEvent, useMemo, useState } from "react";
import { ArrowLeftRight, Check, Lock, X } from "lucide-react";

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

export function QuickLogDrawer({
  open,
  onClose,
  accounts,
  goals,
  categories,
  liveFxRate,
  onCreateTransaction,
  onCreateFxTransfer,
  isSubmitting,
  isOffline = false,
}: QuickLogDrawerProps) {
  const activeAccounts = useMemo(() => {
    const active = accounts.filter((a) => a.is_active);
    return active.length > 0 ? active : accounts;
  }, [accounts]);

  const initialFrom = useMemo(
    () => resolveDefaultAccount(activeAccounts, getLastFromAccountId()),
    [activeAccounts],
  );
  const initialTo = useMemo(() => {
    const candidate = resolveDefaultAccount(activeAccounts, getLastToAccountId());
    return candidate;
  }, [activeAccounts]);

  const [mode, setMode] = useState<QuickLogMode>("Expense");
  const [date, setDate] = useState<string>(() => localIsoDate(0));
  const [fromAccountId, setFromAccountId] = useState<string>(() =>
    initialFrom ? String(initialFrom.id) : "",
  );
  const [toAccountId, setToAccountId] = useState<string>(() =>
    initialTo && initialTo.id !== initialFrom?.id ? String(initialTo.id) : "",
  );
  const [currency, setCurrency] = useState<Currency>(() => initialFrom?.currency ?? "COP");
  const [amount, setAmount] = useState<string>("");
  const [fxRate, setFxRate] = useState<string>(() =>
    initialFrom?.currency === "USD" && liveFxRate ? liveFxRate : "",
  );
  const [category, setCategory] = useState<string>("");
  const [goalId, setGoalId] = useState<string>("");
  const [description, setDescription] = useState<string>("");

  // FX Transfer specific fields
  const [fxFromAmount, setFxFromAmount] = useState<string>("");
  const [fxToAmount, setFxToAmount] = useState<string>("");

  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-log-title"
    >
      {/* Backdrop click closes */}
      <button
        type="button"
        aria-label="Dismiss quick log"
        onClick={onClose}
        className="fixed inset-0 -z-10 cursor-default"
      />

      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-700/80 bg-[#111619] shadow-2xl sm:max-w-lg sm:rounded-xl">
        {/* Drag handle indicator (mobile) */}
        <div className="flex justify-center pt-2 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-700" />
        </div>

        {/* Sticky Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 id="quick-log-title" className="text-base font-semibold text-slate-100">
              Quick Log
            </h2>
            <p className="text-[11px] text-slate-400">
              {isFxMode
                ? "Atomic 2-leg COP ↔ USD conversion"
                : "Fast entry with smart defaults & locked USD FX"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick log"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher Pills */}
        <div
          role="tablist"
          aria-label="Transaction mode"
          className="grid grid-cols-3 gap-1.5 border-b border-slate-800/80 bg-[#0d1216] px-4 py-2.5 sm:grid-cols-6"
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
                className={`min-h-[36px] rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                  active
                    ? opt.value === "Expense"
                      ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/45"
                      : opt.value === "FxTransfer"
                        ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/45"
                        : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/45"
                    : "bg-slate-900/70 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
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
            <div className="rounded-xl border border-slate-800 bg-[#0b0f12] p-3">
              <div className="flex items-center justify-between">
                <label htmlFor="ql-amount" className="text-[11px] font-medium text-slate-400">
                  Amount
                </label>
                <div className="inline-flex rounded-md border border-slate-700/80 bg-[#111619] p-0.5 text-[11px] font-semibold">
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
                            ? "bg-blue-500/25 text-blue-200"
                            : "bg-emerald-500/25 text-emerald-200"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-lg font-bold text-slate-400">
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
                  className="w-full bg-transparent text-2xl font-bold text-slate-100 placeholder-slate-600 tabular-nums focus:outline-none"
                />
              </div>
            </div>
          ) : (
            /* FX Transfer 2-Leg Amounts */
            <div className="space-y-3 rounded-xl border border-sky-900/50 bg-[#0b0f12] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Linked 2-Leg Conversion</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="ql-fx-from-amt" className="mb-1 block text-[11px] text-slate-400">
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
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-[#111619] px-3 py-2 text-sm font-semibold text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ql-fx-to-amt" className="mb-1 block text-[11px] text-slate-400">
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
                    className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-[#111619] px-3 py-2 text-sm font-semibold text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Account Selectors */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(needsFrom || isFxMode) && (
              <div>
                <label htmlFor="ql-from-account" className="mb-1 block text-slate-400">
                  From Account
                </label>
                <select
                  id="ql-from-account"
                  required
                  value={fromAccountId}
                  onChange={(e) => handleFromSelect(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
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
                <label htmlFor="ql-to-account" className="mb-1 block text-slate-400">
                  To Account
                </label>
                <select
                  id="ql-to-account"
                  required
                  value={toAccountId}
                  onChange={(e) => handleToSelect(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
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
          {(currency === "USD" || isFxMode) && (
            <div className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-2.5">
              <label
                htmlFor="ql-fx-rate"
                className="mb-1 flex items-center justify-between text-[11px] font-medium text-blue-200"
              >
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  Locked FX Rate (COP per 1 USD)
                </span>
                <span className="text-[10px] text-blue-300/80">Locked on save</span>
              </label>
              <input
                id="ql-fx-rate"
                type="text"
                inputMode="decimal"
                required={isFxMode}
                placeholder={liveFxRate ? `Live rate (${liveFxRate})` : "e.g. 3450.00"}
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-1.5 text-sm text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
              />
            </div>
          )}

          {/* Quick Category Chips (Expense & Income) */}
          {(mode === "Expense" || mode === "Income") && (
            <div>
              <label htmlFor="ql-category" className="mb-1.5 block text-slate-400">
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
                        className={`inline-flex min-h-[32px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          selected
                            ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                            : "border-slate-700/80 bg-[#0b0f12] text-slate-300 hover:border-slate-600 hover:text-white"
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
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>
          )}

          {/* Date + Quick Chips & Goal */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="ql-date" className="text-slate-400">
                  Date
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDate(today)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      date === today
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(yesterday)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                      date === yesterday
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400 hover:text-slate-200"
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
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-1.5 text-sm text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ql-goal" className="mb-1 block text-slate-400">
                Goal (optional)
              </label>
              <select
                id="ql-goal"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-1.5 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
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
            <label htmlFor="ql-description" className="mb-1 block text-slate-400">
              Description (optional)
            </label>
            <input
              id="ql-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Coffee, groceries, rent..."
              className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {error}
            </div>
          )}
        </form>

        {/* Sticky Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-[#0d1216] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="quick-log-form"
            disabled={isSubmitting || isOffline}
            className="min-h-[44px] flex-1 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
          >
            {isSubmitting ? "Saving..." : isFxMode ? "Save Linked FX Transfer" : `Save ${mode}`}
          </button>
        </div>
      </div>
    </div>
  );
}
