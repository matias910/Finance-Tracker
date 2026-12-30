import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, Pencil, X } from "lucide-react";

import { Collapsible } from "../../components/motion";
import { MoneyDisplay } from "../../components/ui/MoneyDisplay";
import { useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import {
  clampPctForCss,
  formatDecimalInputDisplay,
  isNegativeMoney,
  isZeroMoney,
  parseDecimalInputToApiString,
} from "../../lib/money";
import type { CashReality, CurrentPosition } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CurrentPositionCardProps {
  position: CurrentPosition;
  cashReality?: CashReality;
  onUpdateFloor: (newFloorCop: string) => Promise<void>;
  isUpdatingFloor: boolean;
  isOffline?: boolean;
  staggerIndex?: number;
}

export function CurrentPositionCard({
  position,
  cashReality,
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
  const [uncommittedOpen, setUncommittedOpen] = useState(false);

  const bufferNegative = isNegativeMoney(position.buffer_cop);
  const isSafe = position.floor_status === "SAFE";
  const uncommittedNegative = cashReality ? isNegativeMoney(cashReality.uncommitted_cop) : false;
  const hasGoalPace = cashReality ? !isZeroMoney(cashReality.active_goals_monthly_pace_cop) : false;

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
            <MoneyDisplay value={fmt.cop(position.net_worth_cop)} animate />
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
              <MoneyDisplay value={fmt.cop(position.available_cop)} animate />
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

        {/* Smart Cash Reality Check (Uncommitted Cash) */}
        {cashReality && (
          <div className="rounded-2xl bg-surface-2/80 px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setUncommittedOpen((prev) => !prev)}
              aria-expanded={uncommittedOpen}
              aria-label={t("dash.toggleUncommitted")}
              className="flex w-full items-center justify-between gap-2 text-left transition hover:opacity-90 focus:outline-none"
            >
              <span className="text-[11px] font-medium text-muted">{t("dash.uncommitted")}</span>
              <span className="inline-flex items-center gap-1.5">
                <MoneyDisplay
                  value={fmt.cop(cashReality.uncommitted_cop)}
                  animate
                  className={`text-xs font-semibold ${
                    uncommittedNegative ? "text-expense" : "text-ink"
                  }`}
                />
                <ChevronDown
                  className={`h-3.5 w-3.5 text-subtle transition-transform duration-200 ${
                    uncommittedOpen ? "rotate-180" : ""
                  }`}
                />
              </span>
            </button>

            <Collapsible open={uncommittedOpen}>
              <div className="mt-2.5 space-y-1.5 border-t border-hairline pt-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-muted">
                  <span>{t("dash.availableCash")}</span>
                  <span className="font-medium text-ink tabular-nums">
                    {fmt.cop(cashReality.available_cop)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-muted">
                  <span>− {t("dash.reservedForGoals")}</span>
                  <span className="tabular-nums">
                    {fmt.cop(cashReality.active_goals_reserved_cop)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-muted">
                  {cashReality.upcoming_scheduled_count > 0 ? (
                    <Link
                      to="/transactions?tab=scheduled"
                      className="underline decoration-hairline-strong underline-offset-2 transition hover:text-accent"
                    >
                      − {t("dash.upcomingScheduled")} ({cashReality.upcoming_scheduled_count})
                    </Link>
                  ) : (
                    <span>
                      − {t("dash.upcomingScheduled")} ({cashReality.upcoming_scheduled_count})
                    </span>
                  )}
                  <span className="tabular-nums">
                    {fmt.cop(cashReality.upcoming_scheduled_expenses_cop)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-hairline pt-1.5 font-semibold">
                  <span className="text-ink">{t("dash.uncommittedCash")}</span>
                  <MoneyDisplay
                    value={fmt.cop(cashReality.uncommitted_cop)}
                    className={uncommittedNegative ? "text-expense" : "text-positive"}
                  />
                </div>

                {hasGoalPace && (
                  <p className="pt-0.5 text-[10px] text-subtle tabular-nums">
                    {t("dash.monthlyGoalPace")}:{" "}
                    {fmt.cop(cashReality.active_goals_monthly_pace_cop)}
                    {t("goal.perMonth")}
                  </p>
                )}
              </div>
            </Collapsible>
          </div>
        )}
      </div>
    </DashboardCard>
  );
}
