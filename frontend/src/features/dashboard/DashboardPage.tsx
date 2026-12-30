import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, ChevronDown, RefreshCw } from "lucide-react";

import { api } from "../../lib/api";
import { useFormatters } from "../../lib/appSettings";
import { useT, type TranslationKey } from "../../lib/i18n";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { OverviewGranularity, PeriodPreset } from "../../lib/types";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { ActiveGoalsCard } from "./ActiveGoalsCard";
import { CategoryBreakdownChart } from "./CategoryBreakdownChart";
import { CategoryTableCard } from "./CategoryTableCard";
import { CurrentPositionCard } from "./CurrentPositionCard";
import { FxPopover } from "./FxPopover";
import { HealthModal } from "./HealthModal";
import { MonthlyOverviewCard } from "./MonthlyOverviewCard";
import { NetWorthEvolutionChart } from "./NetWorthEvolutionChart";
import { PeriodCashFlowCard } from "./PeriodCashFlowCard";

const PERIOD_OPTIONS: { value: PeriodPreset; key: TranslationKey }[] = [
  { value: "this_month", key: "dash.period.this_month" },
  { value: "last_month", key: "dash.period.last_month" },
  { value: "ytd", key: "dash.period.ytd" },
  { value: "all_time", key: "dash.period.all_time" },
  { value: "custom", key: "dash.period.custom" },
];

export function DashboardPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const fmt = useFormatters();
  const t = useT();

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
    <div className="space-y-4">
      {/* Compact Single-Row Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Period Selector Pill */}
          <div className="relative inline-flex items-center">
            <select
              aria-label="Dashboard period"
              value={period}
              onChange={(e) => setPeriod(e.target.value as PeriodPreset)}
              className="appearance-none rounded-full border border-hairline-strong bg-surface py-1.5 pr-8 pl-3.5 text-xs font-medium text-ink transition hover:border-accent/50 focus:border-accent focus:outline-none"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {t(opt.key)}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-muted" />
          </div>

          {/* Custom Date Inputs — only shown when Custom is selected */}
          {period === "custom" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                aria-label="Custom start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-full border border-hairline-strong bg-surface px-3 py-1 text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
              />
              <span className="text-xs text-subtle">–</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-full border border-hairline-strong bg-surface px-3 py-1 text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {dashboardQuery.isFetching && !dashboardQuery.isLoading && (
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-muted" />
          )}
        </div>

        {/* Right: Subtle USD/COP Rate Pill */}
        {report && (
          <button
            type="button"
            onClick={() => setFxOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-xs transition hover:border-hairline-strong"
          >
            <span className="text-muted">USD/COP</span>
            <span className="font-semibold text-ink tabular-nums">
              {fmt.fxRate(report.fx.rate)}
            </span>
            {report.fx.is_manual_override && (
              <span className="rounded-full bg-info-soft px-1.5 py-0.5 text-[10px] font-medium text-info">
                Manual
              </span>
            )}
            {report.fx.is_stale && (
              <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning">
                Stale
              </span>
            )}
          </button>
        )}
      </div>

      {/* Calm Integrity Alert Banner — only rendered if an integrity check fails */}
      {report && report.health.status !== "OK" && (
        <button
          type="button"
          onClick={() => setHealthOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-expense/30 bg-expense-soft px-4 py-2.5 text-left text-xs text-expense transition hover:border-expense/50"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong className="font-semibold">{t("dash.integrityWarning")}</strong>{" "}
              {report.health.failing_check_count} check
              {report.health.failing_check_count === 1 ? "" : "s"} require attention.
            </span>
          </span>
          <span className="shrink-0 font-medium underline underline-offset-2">
            {t("dash.inspect")}
          </span>
        </button>
      )}

      {/* Loading / Error states */}
      {dashboardQuery.isLoading && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-xl border border-hairline bg-surface"
            />
          ))}
        </div>
      )}

      {dashboardQuery.isError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-expense/30 bg-expense-soft p-4 text-sm text-expense"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {isOffline
              ? "This dashboard period is not cached offline yet. Reconnect or switch to a previously viewed period."
              : "Failed to load dashboard data. Please verify the selected period or try again."}
          </span>
        </div>
      )}

      {/* Exact 3x3 Dashboard Grid (lg:grid-cols-3 keeps desktop & tablet landscape locked in 3x3) */}
      {report && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {/* Row 1 */}
          <CurrentPositionCard
            position={report.current_position}
            onUpdateFloor={async (val) => {
              await floorMutation.mutateAsync(val);
            }}
            isUpdatingFloor={floorMutation.isPending}
            isOffline={isOffline}
          />
          <CategoryTableCard
            title={t("dash.spendingByCategory")}
            rows={report.spending_by_category}
          />
          <CategoryTableCard title={t("dash.incomeByCategory")} rows={report.income_by_category} />

          {/* Row 2 */}
          <NetWorthEvolutionChart points={report.net_worth_evolution} />
          <CategoryBreakdownChart
            title={t("dash.spendingBreakdown")}
            rows={report.spending_by_category}
            variant="spending"
          />
          <CategoryBreakdownChart
            title={t("dash.incomeBreakdown")}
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
