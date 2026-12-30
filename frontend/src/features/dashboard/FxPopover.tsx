import { type FormEvent, useState } from "react";
import { RefreshCw, RotateCcw, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence, type PresenceState } from "../../components/motion";
import { useFormatters } from "../../lib/appSettings";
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

export function FxPopover(props: FxPopoverProps) {
  const { mounted, state } = useAnimatedPresence(props.open, 200);

  if (!mounted) return null;

  return (
    <ModalPortal>
      <FxPopoverContent {...props} presenceState={state} />
    </ModalPortal>
  );
}

function FxPopoverContent({
  fx,
  onClose,
  onRefresh,
  onSetOverride,
  onClearOverride,
  isBusy,
  isOffline = false,
  presenceState,
}: FxPopoverProps & { presenceState: PresenceState }) {
  const fmt = useFormatters();
  const [rateInput, setRateInput] = useState(fx.rate);
  const [error, setError] = useState<string | null>(null);

  const isVisible = presenceState === "open";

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
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        presenceState === "exiting" ? "pointer-events-none" : ""
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="USD/COP FX Rate Controls"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
          isVisible ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        className={`relative z-10 w-full max-w-sm rounded-3xl border border-hairline-strong bg-surface p-5 shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
          isVisible ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
        }`}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">USD/COP Valuation Rate</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close FX controls"
            className="rounded-lg p-1 text-muted hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 rounded-2xl bg-surface-2 p-3.5 text-xs">
          <div className="flex items-baseline justify-between">
            <span className="text-muted">Active Rate</span>
            <span className="text-base font-semibold text-positive tabular-nums">
              {fmt.fxRate(fx.rate)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
            <span>Source</span>
            <span className="font-medium text-ink">{fx.source}</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-muted">
            <span>Observed</span>
            <span className="tabular-nums">{new Date(fx.observed_at).toLocaleString()}</span>
          </div>
          {fx.is_stale && (
            <p className="mt-2.5 rounded-md bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
              Rate is stale — live providers were unreachable. Using last stored rate.
            </p>
          )}
        </div>

        {isOffline && (
          <p className="mt-3 rounded-lg border border-warning/30 bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
            Offline — FX refresh and manual override are disabled in read-only mode.
          </p>
        )}

        <div className="mt-3.5 flex gap-2">
          <button
            type="button"
            disabled={isBusy || isOffline}
            onClick={() => onRefresh()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`} />
            Refresh Live
          </button>
          {fx.is_manual_override && (
            <button
              type="button"
              disabled={isBusy || isOffline}
              onClick={() => onClearOverride()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-medium text-warning transition hover:opacity-85 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear Override
            </button>
          )}
        </div>

        <form onSubmit={handleOverride} className="mt-4 space-y-2 border-t border-hairline pt-3.5">
          <label htmlFor="manual-fx-input" className="block text-[11px] font-medium text-muted">
            Manual Valuation Override (COP per 1 USD)
          </label>
          <div className="flex gap-2">
            <input
              id="manual-fx-input"
              type="text"
              disabled={isOffline}
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              className="flex-1 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-xs text-ink tabular-nums focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isBusy || isOffline}
              className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-accent-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Apply
            </button>
          </div>
          {error && <p className="text-[11px] text-expense">{error}</p>}
        </form>
      </div>
    </div>
  );
}
