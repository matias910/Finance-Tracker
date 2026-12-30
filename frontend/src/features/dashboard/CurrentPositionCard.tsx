import { type FormEvent, useState } from "react";
import { Check, Pencil, X } from "lucide-react";

import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import {
  clampPctForCss,
  formatDecimalInputDisplay,
  isNegativeMoney,
  parseDecimalInputToApiString,
} from "../../lib/money";
import type { CurrentPosition } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CurrentPositionCardProps {
  position: CurrentPosition;
  onUpdateFloor: (newFloorCop: string) => Promise<void>;
  isUpdatingFloor: boolean;
  isOffline?: boolean;
  staggerIndex?: number;
}

export function CurrentPositionCard({
  position,
  onUpdateFloor,
  isUpdatingFloor,
  isOffline = false,
  staggerIndex,
}: CurrentPositionCardProps) {
  const fmt = useFormatters();
  const t = useT();
  const [editingFloor, setEditingFloor] = useState(false);
  const [floorInput, setFloorInput] = useState(() =>
    formatDecimalInputDisplay(position.net_worth_floor_cop, fmt.numberFormat),
  );
  const [floorError, setFloorError] = useState<string | null>(null);

  const bufferNegative = isNegativeMoney(position.buffer_cop);
  const isSafe = position.floor_status === "SAFE";

  const handleFloorSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFloorError(null);
    const parsed = parseDecimalInputToApiString(floorInput, fmt.numberFormat);
    if (!parsed) {
      setFloorError("Enter a valid non-negative COP amount.");
      return;
    }
    try {
      await onUpdateFloor(parsed);
      setEditingFloor(false);
    } catch {
      setFloorError("Failed to update floor.");
    }
  };

  return (
    <DashboardCard
      title={t("dash.currentPosition")}
      staggerIndex={staggerIndex}
      ambientGlow
      headerRight={
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${
            isSafe ? "bg-positive-soft text-positive" : "bg-expense-soft text-expense"
          }`}
        >
          {position.floor_status}
        </span>
      }
    >
      <div className="flex flex-1 flex-col justify-between gap-5">
        {/* Open Hero Net Worth */}
        <div className="pt-0.5">
          <div className="text-[11px] font-medium text-muted">Net Worth</div>
          <div className="mt-1 text-3xl font-semibold tracking-tight text-ink tabular-nums xl:text-[32px]">
            <MoneyDisplay value={fmt.cop(position.net_worth_cop)} />
          </div>
          <div className="mt-1 text-[11px] text-subtle">COP Equivalent</div>
        </div>

        {/* Borderless Tonal COP / USD Split & Soft Pill Bar */}
        <div className="rounded-2xl bg-surface-2 p-3.5">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-muted">COP</div>
              <div className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                {fmt.cop(position.cop_total)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-muted">USD</div>
              <div className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                {fmt.usd(position.usd_total, { decimals: 2 })}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-muted">USD (COP)</div>
              <div className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                {fmt.cop(position.usd_value_cop)}
              </div>
            </div>
          </div>

          <div className="mt-3">
            <div
              className="flex h-2 w-full overflow-hidden rounded-full bg-track"
              title={`COP ${position.cop_share_pct}% / USD ${position.usd_share_pct}%`}
              aria-label={`Currency mix: COP ${position.cop_share_pct}%, USD ${position.usd_share_pct}%`}
            >
              <div
                className="bg-accent transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                style={{ width: clampPctForCss(position.cop_share_pct) }}
              />
              <div
                className="bg-[#5B82A6] transition-[width] duration-500 ease-[var(--ease-emphasized)]"
                style={{ width: clampPctForCss(position.usd_share_pct) }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] text-muted tabular-nums">
              <span>COP {position.cop_share_pct}%</span>
              <span>USD {position.usd_share_pct}%</span>
            </div>
          </div>
        </div>

        {/* Bottom 3-metric strip */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <div>
            <div className="text-[10px] text-muted">Available COP</div>
            <div className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
              {fmt.cop(position.available_cop)}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1 text-[10px] text-muted">
              <span>NW Floor</span>
              {!editingFloor && (
                <button
                  type="button"
                  disabled={isOffline}
                  title={isOffline ? "Available when online" : "Edit Net Worth Floor"}
                  onClick={() => {
                    setFloorInput(
                      formatDecimalInputDisplay(position.net_worth_floor_cop, fmt.numberFormat),
                    );
                    setFloorError(null);
                    setEditingFloor(true);
                  }}
                  aria-label="Edit Net Worth Floor"
                  className="text-subtle transition hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
            {editingFloor ? (
              <form onSubmit={handleFloorSubmit} className="mt-0.5 flex items-center gap-1">
                <input
                  type="text"
                  inputMode="decimal"
                  value={floorInput}
                  onChange={(e) => setFloorInput(e.target.value)}
                  onBlur={() => {
                    const parsed = parseDecimalInputToApiString(floorInput, fmt.numberFormat);
                    if (parsed) {
                      setFloorInput(formatDecimalInputDisplay(parsed, fmt.numberFormat));
                    }
                  }}
                  aria-label="Net Worth Floor COP"
                  className="w-24 rounded-lg border border-accent/60 bg-canvas px-1.5 py-0.5 text-[11px] text-ink tabular-nums focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isUpdatingFloor}
                  aria-label="Save floor"
                  className="text-positive hover:text-accent-hover"
                >
                  <Check className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingFloor(false)}
                  aria-label="Cancel floor edit"
                  className="text-muted hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </form>
            ) : (
              <div className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                {fmt.cop(position.net_worth_floor_cop)}
              </div>
            )}
          </div>

          <div className="text-right">
            <div className="text-[10px] text-muted">Buffer</div>
            <div
              className={`mt-0.5 text-xs font-semibold tabular-nums ${
                bufferNegative ? "text-expense" : "text-positive"
              }`}
            >
              {fmt.cop(position.buffer_cop)}
            </div>
          </div>
        </div>

        {floorError && <p className="text-xs text-expense">{floorError}</p>}
      </div>
    </DashboardCard>
  );
}
