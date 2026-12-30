import { type FormEvent, useState } from "react";
import { Trash2, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence, type PresenceState } from "../../components/motion";
import { ApiError } from "../../lib/api";
import type {
  Account,
  Currency,
  GoalMetrics,
  Transaction,
  TransactionCategories,
  TransactionType,
  TransactionWritePayload,
} from "../../lib/types";

interface TransactionFormModalProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  goals: GoalMetrics[];
  categories: TransactionCategories;
  liveFxRate: string | null;
  editing: Transaction | null;
  onSubmit: (payload: TransactionWritePayload) => Promise<void>;
  onDelete?: () => void;
  isSubmitting: boolean;
  isOffline?: boolean;
}

const TXN_TYPES: TransactionType[] = ["Expense", "Income", "Transfer", "Lend", "Return"];

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function TransactionFormModal(props: TransactionFormModalProps) {
  const { mounted, state } = useAnimatedPresence(props.open, 220);

  if (!mounted) return null;

  return (
    <ModalPortal>
      <TransactionFormModalContent
        key={props.editing ? `edit-${props.editing.id}` : "new"}
        {...props}
        presenceState={state}
      />
    </ModalPortal>
  );
}

function TransactionFormModalContent({
  onClose,
  accounts,
  goals,
  categories,
  liveFxRate,
  editing,
  onSubmit,
  onDelete,
  isSubmitting,
  isOffline = false,
  presenceState,
}: TransactionFormModalProps & { presenceState: PresenceState }) {
  const [date, setDate] = useState(editing?.date ?? todayIso());
  const [txnType, setTxnType] = useState<TransactionType>(editing?.transaction_type ?? "Expense");
  const [fromAccountId, setFromAccountId] = useState<string>(
    editing?.from_account ? String(editing.from_account) : "",
  );
  const [toAccountId, setToAccountId] = useState<string>(
    editing?.to_account ? String(editing.to_account) : "",
  );
  const [currency, setCurrency] = useState<Currency>(editing?.currency ?? "COP");
  const [amount, setAmount] = useState(editing?.amount ?? "");
  const [category, setCategory] = useState(editing?.category ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [goalId, setGoalId] = useState<string>(editing?.goal ? String(editing.goal) : "");
  const [fxRate, setFxRate] = useState<string>(editing ? (editing.fx_rate ?? "") : "");
  const [transferId, setTransferId] = useState(editing?.transfer_id ?? "");
  const [error, setError] = useState<string | null>(null);

  const isVisible = presenceState === "open";
  const needsFrom = txnType !== "Income";
  const needsTo = txnType !== "Expense";

  const handleAccountSelect = (side: "from" | "to", idStr: string) => {
    if (side === "from") setFromAccountId(idStr);
    else setToAccountId(idStr);

    const acc = accounts.find((a) => String(a.id) === idStr);
    if (acc) {
      setCurrency(acc.currency);
      if (acc.currency === "USD" && !fxRate && liveFxRate && !editing) {
        setFxRate(liveFxRate);
      }
      if (acc.currency === "COP") {
        setFxRate("");
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload: TransactionWritePayload = {
      date,
      transaction_type: txnType,
      from_account: needsFrom && fromAccountId ? Number(fromAccountId) : null,
      to_account: needsTo && toAccountId ? Number(toAccountId) : null,
      category: category.trim(),
      description: description.trim(),
      amount: amount.trim(),
      currency,
      goal: goalId ? Number(goalId) : null,
      fx_rate: currency === "USD" && fxRate.trim() ? fxRate.trim() : null,
      transfer_id: transferId.trim(),
    };

    try {
      await onSubmit(payload);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError("Failed to save transaction.");
      }
    }
  };

  const suggestedCategories =
    txnType === "Income" ? categories.income : txnType === "Expense" ? categories.expense : [];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        presenceState === "exiting" ? "pointer-events-none" : ""
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="txn-modal-title"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
          isVisible ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        className={`relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-hairline-strong bg-surface p-5 shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] sm:p-6 ${
          isVisible ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
        }`}
      >
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <h2 id="txn-modal-title" className="text-base font-semibold text-ink">
            {editing ? "Edit Transaction" : "New Transaction"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction modal"
            className="rounded-full p-1.5 text-muted hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-date">
                Date
              </label>
              <input
                id="txn-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-type">
                Type
              </label>
              <select
                id="txn-type"
                value={txnType}
                onChange={(e) => setTxnType(e.target.value as TransactionType)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              >
                {TXN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {needsFrom && (
              <div>
                <label className="mb-1 block text-muted" htmlFor="txn-from">
                  From Account
                </label>
                <select
                  id="txn-from"
                  value={fromAccountId}
                  onChange={(e) => handleAccountSelect("from", e.target.value)}
                  className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">Select account...</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {needsTo && (
              <div>
                <label className="mb-1 block text-muted" htmlFor="txn-to">
                  To Account
                </label>
                <select
                  id="txn-to"
                  value={toAccountId}
                  onChange={(e) => handleAccountSelect("to", e.target.value)}
                  className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
                >
                  <option value="">Select account...</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="mb-1 block text-muted" htmlFor="txn-amount">
                Amount
              </label>
              <input
                id="txn-amount"
                type="text"
                inputMode="decimal"
                required
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-currency">
                Currency
              </label>
              <select
                id="txn-currency"
                value={currency}
                onChange={(e) => {
                  const next = e.target.value as Currency;
                  setCurrency(next);
                  if (next === "USD" && !fxRate && liveFxRate && !editing) {
                    setFxRate(liveFxRate);
                  }
                }}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              >
                <option value="COP">COP</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          {currency === "USD" && (
            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-fx-rate">
                Locked Transaction FX Rate (COP per 1 USD)
              </label>
              <input
                id="txn-fx-rate"
                type="text"
                inputMode="decimal"
                placeholder={liveFxRate ? `Auto-lock live rate (${liveFxRate})` : "e.g. 3450.00"}
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-category">
                Category
              </label>
              <input
                id="txn-category"
                list="txn-category-suggestions"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={
                  txnType === "Expense"
                    ? "e.g. Food"
                    : txnType === "Income"
                      ? "e.g. Salary"
                      : "Optional"
                }
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              />
              <datalist id="txn-category-suggestions">
                {suggestedCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-goal">
                Goal (optional)
              </label>
              <select
                id="txn-goal"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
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

          <div>
            <label className="mb-1 block text-muted" htmlFor="txn-desc">
              Description
            </label>
            <input
              id="txn-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional note"
              className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
            />
          </div>

          {txnType === "Transfer" && (
            <div>
              <label className="mb-1 block text-muted" htmlFor="txn-transfer-id">
                Transfer ID (optional, for FX pairs)
              </label>
              <input
                id="txn-transfer-id"
                type="text"
                value={transferId}
                onChange={(e) => setTransferId(e.target.value)}
                placeholder="e.g. FX-003"
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-3">
            <div>
              {editing && onDelete && (
                <button
                  type="button"
                  disabled={isOffline || isSubmitting}
                  title={isOffline ? "Available when online" : "Delete transaction"}
                  onClick={onDelete}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-expense-soft px-3.5 py-2 text-xs font-medium text-expense transition hover:opacity-85 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-surface-2 px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || isOffline}
                className="rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? "Saving..." : editing ? "Save Changes" : "Create Transaction"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
