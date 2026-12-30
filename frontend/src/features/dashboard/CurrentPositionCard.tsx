import { type FormEvent, useState } from "react";
import { Pencil, Check, X } from "lucide-react";

import { clampPctForCss, formatCop, formatUsd, isNegativeMoney } from "../../lib/money";
import type { CurrentPosition } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CurrentPositionCardProps {
  position: CurrentPosition;
  onUpdateFloor: (newFloorCop: string) => Promise<void>;
  isUpdatingFloor: boolean;
  isOffline?: boolean;
}

export function CurrentPositionCard({
  position,
  onUpdateFloor,
  isUpdatingFloor,
  isOffline = false,
}: CurrentPositionCardProps) {
  const [editingFloor, setEditingFloor] = useState(false);
  const [floorInput, setFloorInput] = useState(position.net_worth_floor_cop);
  const [floorError, setFloorError] = useState<string | null>(null);

  const bufferNegative = isNegativeMoney(position.buffer_cop);
  const isSafe = position.floor_status === "SAFE";

  const handleFloorSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFloorError(null);
    const cleaned = floorInput.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      setFloorError("Enter a valid non-negative COP amount.");
      return;
    }
    try {
      await onUpdateFloor(cleaned);
      setEditingFloor(false);
    } catch {
      setFloorError("Failed to update floor.");
    }
  };

  return (
    <DashboardCard title="Current Position">
      <div className="flex flex-1 flex-col justify-between gap-3">
        {/* Top split: Net Worth hero + COP/USD breakdown */}
        <div className="grid grid-cols-12 gap-2.5">
          <div className="col-span-6 flex flex-col justify-center rounded-md border border-slate-800/80 bg-[#151c19] p-3 text-center">
            <span className="text-[11px] font-medium text-slate-400">Net Worth</span>
            <span className="mt-1 text-xl font-bold tracking-tight text-slate-100 tabular-nums xl:text-2xl">
              {formatCop(position.net_worth_cop)}
            </span>
            <span className="mt-0.5 text-[10px] text-slate-500">COP Equivalent</span>
          </div>

          <div className="col-span-6 flex flex-col justify-between gap-2 rounded-md border border-slate-800/80 bg-[#13191d] p-2.5">
            <div className="grid grid-cols-2 gap-2 text-right">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">COP</div>
                <div className="text-xs font-semibold text-slate-200 tabular-nums">
                  {formatCop(position.cop_total)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">USD</div>
                <div className="text-xs font-semibold text-slate-200 tabular-nums">
                  {formatUsd(position.usd_total, { decimals: 2 })}
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                USD Value (COP)
              </div>
              <div className="text-xs font-semibold text-slate-200 tabular-nums">
                {formatCop(position.usd_value_cop)}
              </div>
            </div>

            {/* COP / USD share micro-bar */}
            <div>
              <div
                className="flex h-2.5 w-full overflow-hidden rounded-sm bg-slate-800"
                title={`COP ${position.cop_share_pct}% / USD ${position.usd_share_pct}%`}
                aria-label={`Currency mix: COP ${position.cop_share_pct}%, USD ${position.usd_share_pct}%`}
              >
                <div
                  className="bg-emerald-400 transition-all"
                  style={{ width: clampPctForCss(position.cop_share_pct) }}
                />
                <div
                  className="bg-blue-500 transition-all"
                  style={{ width: clampPctForCss(position.usd_share_pct) }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-slate-400 tabular-nums">
                <span className="text-emerald-400">COP {position.cop_share_pct}%</span>
                <span className="text-blue-400">USD {position.usd_share_pct}%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom 4-metric strip */}
        <div className="grid grid-cols-4 gap-1.5 rounded-md border border-slate-800/70 bg-[#13191d] p-2 text-center">
          <div>
            <div className="text-[10px] text-slate-500">Available COP</div>
            <div className="mt-0.5 text-xs font-semibold text-slate-200 tabular-nums">
              {formatCop(position.available_cop)}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-center gap-1 text-[10px] text-slate-500">
              <span>NW Floor</span>
              {!editingFloor && (
                <button
                  type="button"
                  disabled={isOffline}
                  title={isOffline ? "Available when online" : "Edit Net Worth Floor"}
                  onClick={() => {
                    setFloorInput(position.net_worth_floor_cop);
                    setFloorError(null);
                    setEditingFloor(true);
                  }}
                  aria-label="Edit Net Worth Floor"
                  className="text-slate-500 transition hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-slate-500"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
            {editingFloor ? (
              <form
                onSubmit={handleFloorSubmit}
                className="mt-0.5 flex items-center justify-center gap-1"
              >
                <input
                  type="text"
                  value={floorInput}
                  onChange={(e) => setFloorInput(e.target.value)}
                  aria-label="Net Worth Floor COP"
                  className="w-20 rounded border border-emerald-500/60 bg-[#0b0f12] px-1 py-0.5 text-[11px] text-slate-100 tabular-nums focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isUpdatingFloor}
                  aria-label="Save floor"
                  className="text-emerald-400 hover:text-emerald-300"
                >
                  <Check className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingFloor(false)}
                  aria-label="Cancel floor edit"
                  className="text-slate-400 hover:text-slate-200"
                >
                  <X className="h-3 w-3" />
                </button>
              </form>
            ) : (
              <div className="mt-0.5 text-xs font-semibold text-slate-200 tabular-nums">
                {formatCop(position.net_worth_floor_cop)}
              </div>
            )}
          </div>

          <div>
            <div className="text-[10px] text-slate-500">Buffer</div>
            <div
              className={`mt-0.5 text-xs font-semibold tabular-nums ${
                bufferNegative ? "text-rose-400" : "text-emerald-400"
              }`}
            >
              {formatCop(position.buffer_cop)}
            </div>
          </div>

          <div className="flex flex-col items-center justify-center">
            <div className="text-[10px] text-slate-500">Floor Status</div>
            <span
              className={`mt-0.5 inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                isSafe ? "bg-[#b7e4c7] text-[#092112]" : "bg-rose-400/90 text-rose-950"
              }`}
            >
              {position.floor_status}
            </span>
          </div>
        </div>

        {floorError && <p className="text-xs text-rose-400">{floorError}</p>}
      </div>
    </DashboardCard>
  );
}
