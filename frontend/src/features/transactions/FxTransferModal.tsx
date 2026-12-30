import { type FormEvent, useState } from "react";
import { X } from "lucide-react";

import { ModalPortal, useAnimatedPresence, type PresenceState } from "../../components/motion";
import { ApiError } from "../../lib/api";
import type { Account, FxTransferPayload, GoalMetrics } from "../../lib/types";

interface FxTransferModalProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  goals: GoalMetrics[];
  liveFxRate: string | null;
  onSubmit: (payload: FxTransferPayload) => Promise<void>;
  isSubmitting: boolean;
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function FxTransferModal(props: FxTransferModalProps) {
  const { mounted, state } = useAnimatedPresence(props.open, 220);

  if (!mounted) return null;

  return (
    <ModalPortal>
      <FxTransferModalContent {...props} presenceState={state} />
    </ModalPortal>
  );
}

function FxTransferModalContent({
  onClose,
  accounts,
  goals,
  liveFxRate,
  onSubmit,
  isSubmitting,
  presenceState,
}: FxTransferModalProps & { presenceState: PresenceState }) {
  const [date, setDate] = useState(todayIso());
  const [fromAccountId, setFromAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [fromAmount, setFromAmount] = useState("");
  const [toAmount, setToAmount] = useState("");
  const [fxRate, setFxRate] = useState(liveFxRate ?? "");
  const [goalId, setGoalId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isVisible = presenceState === "open";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fromAccountId || !toAccountId) {
      setError("Select both source and destination accounts.");
      return;
    }
    try {
      await onSubmit({
        date,
        from_account: Number(fromAccountId),
        to_account: Number(toAccountId),
        from_amount: fromAmount.trim(),
        to_amount: toAmount.trim(),
        fx_rate: fxRate.trim(),
        description: description.trim(),
        goal: goalId ? Number(goalId) : null,
      });
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError("Failed to create FX transfer.");
      }
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        presenceState === "exiting" ? "pointer-events-none" : ""
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="fx-transfer-title"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
          isVisible ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        className={`relative z-10 w-full max-w-lg rounded-3xl border border-hairline-strong bg-surface p-5 shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] sm:p-6 ${
          isVisible ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
        }`}
      >
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <h2 id="fx-transfer-title" className="text-base font-semibold text-ink">
            Linked FX Conversion (COP ↔ USD)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close FX transfer modal"
            className="rounded-full p-1.5 text-muted hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-date">
                Date
              </label>
              <input
                id="fx-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-rate">
                Locked FX Rate (COP / USD)
              </label>
              <input
                id="fx-rate"
                type="text"
                inputMode="decimal"
                required
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-from-acc">
                From Account
              </label>
              <select
                id="fx-from-acc"
                required
                value={fromAccountId}
                onChange={(e) => setFromAccountId(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              >
                <option value="">Select...</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-to-acc">
                To Account
              </label>
              <select
                id="fx-to-acc"
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              >
                <option value="">Select...</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-from-amt">
                Outgoing Amount
              </label>
              <input
                id="fx-from-amt"
                type="text"
                inputMode="decimal"
                required
                value={fromAmount}
                onChange={(e) => setFromAmount(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-to-amt">
                Incoming Amount
              </label>
              <input
                id="fx-to-amt"
                type="text"
                inputMode="decimal"
                required
                value={toAmount}
                onChange={(e) => setToAmount(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-goal">
                Goal (optional)
              </label>
              <select
                id="fx-goal"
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

            <div>
              <label className="mb-1 block text-muted" htmlFor="fx-desc">
                Description
              </label>
              <input
                id="fx-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-surface-2 px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.97]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50"
            >
              {isSubmitting ? "Creating..." : "Create Linked Pair"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
