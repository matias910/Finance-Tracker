import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, RefreshCw } from "lucide-react";

import { api } from "../../lib/api";
import { formatFxRate } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import type { OverviewGranularity, PeriodPreset } from "../../lib/types";
import { ActiveGoalsCard } from "./ActiveGoalsCard";
import { CategoryBreakdownChart } from "./CategoryBreakdownChart";
import { CategoryTableCard } from "./CategoryTableCard";
import { CurrentPositionCard } from "./CurrentPositionCard";
import { FxPopover } from "./FxPopover";
import { HealthModal } from "./HealthModal";
import { MonthlyOverviewCard } from "./MonthlyOverviewCard";
import { NetWorthEvolutionChart } from "./NetWorthEvolutionChart";
import { PeriodCashFlowCard } from "./PeriodCashFlowCard";

const PERIOD_OPTIONS: { value: PeriodPreset; label: string }[] = [
  { value: "this_month", label: "This Month" },
  { value: "last_month", label: "Last Month" },
  { value: "ytd", label: "Year to Date" },
  { value: "all_time", label: "All Time" },
  { value: "custom", label: "Custom" },
];

export function DashboardPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const [period, setPeriod] = useState<PeriodPreset>("this_month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [granularity, setGranularity] = useState<OverviewGranularity>("monthly");
  const [healthOpen, setHealthOpen] = useState(false);
  const [fxOpen, setFxOpen] = useState(false);

  const queryParams = {
    period,
    ...(period === "custom" && customStart ? { start_date: customStart } : {}),
    ...(period === "custom" && customEnd ? { end_date: customEnd } : {}),
    overview_granularity: granularity,
  };

  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard(queryParams),
    queryFn: () => api.dashboard(queryParams),
  });

  const fxRefreshMutation = useMutation({
    mutationFn: () => api.fxRefresh(),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const fxOverrideMutation = useMutation({
    mutationFn: (rate: string) => api.fxSetOverride(rate),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const fxClearMutation = useMutation({
    mutationFn: () => api.fxClearOverride(),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const floorMutation = useMutation({
    mutationFn: (floor: string) => api.updateSettings(floor),
    onSuccess: () => invalidateFinanceData(queryClient),
  });

  const report = dashboardQuery.data;

  return (
    <div className="space-y-3">
      {/* Top Banner + Control Bar matching the spreadsheet hierarchy */}
      <div className="overflow-hidden rounded-lg border border-emerald-950/70 bg-[#101518]">
        <div className="bg-[#98d3ae] px-4 py-1.5 text-center text-xs font-bold uppercase tracking-[0.18em] text-[#09150e]">
          Financial Dashboard
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {/* Period Preset */}
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-400">View</span>
              <select
                aria-label="Dashboard period"
                value={period}
                onChange={(e) => setPeriod(e.target.value as PeriodPreset)}
                className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-1 text-xs font-medium text-slate-100 focus:border-emerald-400 focus:outline-none"
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Start / End Dates */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Start Date</span>
              {period === "custom" ? (
                <input
                  type="date"
                  aria-label="Custom start date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-0.5 text-xs text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              ) : (
                <span className="rounded bg-[#0b0f12] px-2 py-1 text-slate-200 tabular-nums">
                  {report?.period.start_date ?? "All"}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">End Date</span>
              {period === "custom" ? (
                <input
                  type="date"
                  aria-label="Custom end date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded border border-slate-700 bg-[#0b0f12] px-2 py-0.5 text-xs text-slate-100 tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              ) : (
                <span className="rounded bg-[#0b0f12] px-2 py-1 text-slate-200 tabular-nums">
                  {report?.period.end_date ?? "Present"}
                </span>
              )}
            </div>

            {/* USD/COP Rate */}
            {report && (
              <button
                type="button"
                onClick={() => setFxOpen(true)}
                className="inline-flex items-center gap-1.5 rounded border border-slate-700/80 bg-[#0b0f12] px-2.5 py-1 text-xs transition hover:border-emerald-500/60"
              >
                <span className="font-semibold text-slate-400">USD/COP Rate</span>
                <span className="font-semibold text-slate-100 tabular-nums">
                  {formatFxRate(report.fx.rate)}
                </span>
                {report.fx.is_manual_override && (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-sky-300">
                    MANUAL
                  </span>
                )}
                {report.fx.is_stale && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-300">
                    STALE
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Right: Health pill */}
          <div className="flex items-center gap-2">
            {dashboardQuery.isFetching && !dashboardQuery.isLoading && (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400" />
            )}
            {report && (
              <button
                type="button"
                onClick={() => setHealthOpen(true)}
                className="inline-flex items-center gap-2 rounded border border-slate-700/80 bg-[#0b0f12] py-0.5 pr-1 pl-2.5 text-xs transition hover:border-emerald-500/60"
              >
                <span className="font-semibold text-slate-300">Health</span>
                <span
                  className={`rounded px-3 py-0.5 text-[11px] font-bold tracking-wide ${
                    report.health.status === "OK"
                      ? "bg-[#b7e4c7] text-[#092112]"
                      : "bg-rose-400/90 text-rose-950"
                  }`}
                >
                  {report.health.status}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Loading / Error states */}
      {dashboardQuery.isLoading && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="h-60 animate-pulse rounded-lg border border-slate-800 bg-[#101518]"
            />
          ))}
        </div>
      )}

      {dashboardQuery.isError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {isOffline
              ? "This dashboard period is not cached offline yet. Reconnect or switch to a previously viewed period."
              : "Failed to load dashboard data. Please verify the selected period or try again."}
          </span>
        </div>
      )}

      {/* Exact 3x3 Dashboard Grid (lg:grid-cols-3 keeps 1280x800 tablet landscape locked in 3x3) */}
      {report && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {/* Row 1 */}
          <CurrentPositionCard
            position={report.current_position}
            onUpdateFloor={async (val) => {
              await floorMutation.mutateAsync(val);
            }}
            isUpdatingFloor={floorMutation.isPending}
            isOffline={isOffline}
          />
          <CategoryTableCard title="Spending by Category" rows={report.spending_by_category} />
          <CategoryTableCard title="Income by Category" rows={report.income_by_category} />

          {/* Row 2 */}
          <NetWorthEvolutionChart points={report.net_worth_evolution} />
          <CategoryBreakdownChart
            title="Spending Breakdown"
            rows={report.spending_by_category}
            variant="spending"
          />
          <CategoryBreakdownChart
            title="Income Breakdown"
            rows={report.income_by_category}
            variant="income"
          />

          {/* Row 3 */}
          <MonthlyOverviewCard
            rows={report.monthly_overview}
            granularity={granularity}
            onGranularityChange={setGranularity}
          />
          <PeriodCashFlowCard cashFlow={report.period_cash_flow} />
          <ActiveGoalsCard goals={report.active_goals} />
        </div>
      )}

      {/* Modals */}
      <HealthModal open={healthOpen} onClose={() => setHealthOpen(false)} />

      {report && (
        <FxPopover
          fx={report.fx}
          open={fxOpen}
          onClose={() => setFxOpen(false)}
          onRefresh={async () => {
            await fxRefreshMutation.mutateAsync();
          }}
          onSetOverride={async (rate) => {
            await fxOverrideMutation.mutateAsync(rate);
          }}
          onClearOverride={async () => {
            await fxClearMutation.mutateAsync();
          }}
          isBusy={
            fxRefreshMutation.isPending || fxOverrideMutation.isPending || fxClearMutation.isPending
          }
          isOffline={isOffline}
        />
      )}
    </div>
  );
}
