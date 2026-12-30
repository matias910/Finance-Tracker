import { type FormEvent, useState } from "react";
import { X } from "lucide-react";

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

export function FxTransferModal({
  open,
  onClose,
  accounts,
  goals,
  liveFxRate,
  onSubmit,
  isSubmitting,
}: FxTransferModalProps) {
  const [date, setDate] = useState(todayIso());
  const [fromAccountId, setFromAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [fromAmount, setFromAmount] = useState("");
  const [toAmount, setToAmount] = useState("");
  const [fxRate, setFxRate] = useState(liveFxRate ?? "");
  const [goalId, setGoalId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fx-transfer-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-700/80 bg-[#111619] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 id="fx-transfer-title" className="text-base font-semibold text-slate-100">
            Linked FX Conversion (COP ↔ USD)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close FX transfer modal"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400" htmlFor="fx-date">
                Date
              </label>
              <input
                id="fx-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-slate-400" htmlFor="fx-rate">
                Locked FX Rate (COP / USD)
              </label>
              <input
                id="fx-rate"
                type="text"
                inputMode="decimal"
                required
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400" htmlFor="fx-from-acc">
                From Account
              </label>
              <select
                id="fx-from-acc"
                required
                value={fromAccountId}
                onChange={(e) => setFromAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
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
              <label className="mb-1 block text-slate-400" htmlFor="fx-to-acc">
                To Account
              </label>
              <select
                id="fx-to-acc"
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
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
              <label className="mb-1 block text-slate-400" htmlFor="fx-from-amt">
                Outgoing Amount
              </label>
              <input
                id="fx-from-amt"
                type="text"
                inputMode="decimal"
                required
                value={fromAmount}
                onChange={(e) => setFromAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-slate-400" htmlFor="fx-to-amt">
                Incoming Amount
              </label>
              <input
                id="fx-to-amt"
                type="text"
                inputMode="decimal"
                required
                value={toAmount}
                onChange={(e) => setToAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400" htmlFor="fx-goal">
                Goal (optional)
              </label>
              <select
                id="fx-goal"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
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
              <label className="mb-1 block text-slate-400" htmlFor="fx-desc">
                Description
              </label>
              <input
                id="fx-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-2 text-slate-100 focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {isSubmitting ? "Creating..." : "Create Linked Pair"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
