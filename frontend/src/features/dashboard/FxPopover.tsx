import { type FormEvent, useState } from "react";
import { RefreshCw, RotateCcw, X } from "lucide-react";

import { formatFxRate } from "../../lib/money";
import type { FxRateSnapshot } from "../../lib/types";

interface FxPopoverProps {
  fx: FxRateSnapshot;
  open: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSetOverride: (rate: string) => Promise<void>;
  onClearOverride: () => Promise<void>;
  isBusy: boolean;
  isOffline?: boolean;
}

export function FxPopover({
  fx,
  open,
  onClose,
  onRefresh,
  onSetOverride,
  onClearOverride,
  isBusy,
  isOffline = false,
}: FxPopoverProps) {
  const [rateInput, setRateInput] = useState(fx.rate);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleOverride = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = rateInput.trim();
    if (!/^\d+(\.\d{1,6})?$/.test(cleaned) || Number(cleaned) <= 0) {
      setError("Enter a positive USD/COP rate (up to 6 decimals).");
      return;
    }
    try {
      await onSetOverride(cleaned);
      onClose();
    } catch {
      setError("Failed to apply manual override.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="USD/COP FX Rate Controls"
    >
      <div className="w-full max-w-sm rounded-xl border border-slate-700/80 bg-[#111619] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">USD/COP Valuation Rate</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close FX controls"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 rounded-lg border border-slate-800 bg-[#0b0f12] p-3 text-xs">
          <div className="flex items-baseline justify-between">
            <span className="text-slate-400">Active Rate</span>
            <span className="text-base font-bold text-emerald-300 tabular-nums">
              {formatFxRate(fx.rate)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>Source</span>
            <span className="font-medium text-slate-200">{fx.source}</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
            <span>Observed</span>
            <span className="tabular-nums">{new Date(fx.observed_at).toLocaleString()}</span>
          </div>
          {fx.is_stale && (
            <p className="mt-2 rounded bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300">
              Rate is stale — live providers were unreachable. Using last stored rate.
            </p>
          )}
        </div>

        {isOffline && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            Offline — FX refresh and manual override are disabled in read-only mode.
          </p>
        )}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={isBusy || isOffline}
            onClick={() => onRefresh()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Live
          </button>
          {fx.is_manual_override && (
            <button
              type="button"
              disabled={isBusy || isOffline}
              onClick={() => onClearOverride()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear Override
            </button>
          )}
        </div>

        <form onSubmit={handleOverride} className="mt-4 space-y-2 border-t border-slate-800 pt-3">
          <label htmlFor="manual-fx-input" className="block text-[11px] font-medium text-slate-400">
            Manual Valuation Override (COP per 1 USD)
          </label>
          <div className="flex gap-2">
            <input
              id="manual-fx-input"
              type="text"
              disabled={isOffline}
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              className="flex-1 rounded-lg border border-slate-700 bg-[#0b0f12] px-3 py-1.5 text-xs text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isBusy || isOffline}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Apply
            </button>
          </div>
          {error && <p className="text-[11px] text-rose-400">{error}</p>}
        </form>
      </div>
    </div>
  );
}
