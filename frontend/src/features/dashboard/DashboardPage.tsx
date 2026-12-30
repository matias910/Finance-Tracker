import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";

import { Collapsible } from "../../components/motion";
import { api } from "../../lib/api";
import { useAppSettings, useFormatters } from "../../lib/appSettings";
import { useT, type TranslationKey } from "../../lib/i18n";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { OverviewGranularity, PeriodPreset } from "../../lib/types";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { ActiveGoalsCard } from "./ActiveGoalsCard";
import { CategoryBreakdownChart } from "./CategoryBreakdownChart";
import { CategoryCapsModal } from "./CategoryCapsModal";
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

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTHS_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

interface YearMonth {
  year: number;
  month: number; // 1..12
}

function getCurrentYearMonth(): YearMonth {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function shiftYearMonth(ym: YearMonth, deltaMonths: number): YearMonth {
  const total = ym.year * 12 + (ym.month - 1) + deltaMonths;
  return {
    year: Math.floor(total / 12),
    month: (((total % 12) + 12) % 12) + 1,
  };
}

function sameYearMonth(a: YearMonth, b: YearMonth): boolean {
  return a.year === b.year && a.month === b.month;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

function monthBounds(ym: YearMonth): { start: string; end: string } {
  const y = String(ym.year).padStart(4, "0");
  const m = String(ym.month).padStart(2, "0");
  const lastDay = String(daysInMonth(ym.year, ym.month)).padStart(2, "0");
  return { start: `${y}-${m}-01`, end: `${y}-${m}-${lastDay}` };
}

export function DashboardPage() {
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const isOffline = !isOnline;
  const fmt = useFormatters();
  const { language } = useAppSettings();
  const t = useT();

  const [period, setPeriod] = useState<PeriodPreset>("this_month");
  const [steppedMonth, setSteppedMonth] = useState<YearMonth | null>(null);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [granularity, setGranularity] = useState<OverviewGranularity>("monthly");
  const [healthOpen, setHealthOpen] = useState(false);
  const [fxOpen, setFxOpen] = useState(false);
  const [capsOpen, setCapsOpen] = useState(false);

  const currentYM = getCurrentYearMonth();
  const lastYM = shiftYearMonth(currentYM, -1);

  const activeMonth: YearMonth | null =
    period === "this_month"
      ? currentYM
      : period === "last_month"
        ? lastYM
        : period === "custom" && steppedMonth
          ? steppedMonth
          : null;

  const showMonthStepper = activeMonth !== null;
  const isAtCurrentMonth = activeMonth !== null && sameYearMonth(activeMonth, currentYM);

  const stepMonth = (delta: -1 | 1) => {
    if (!activeMonth) return;
    const next = shiftYearMonth(activeMonth, delta);
    if (
      next.year > currentYM.year ||
      (next.year === currentYM.year && next.month > currentYM.month)
    ) {
      return;
    }
    if (sameYearMonth(next, currentYM)) {
      setPeriod("this_month");
      setSteppedMonth(null);
      setCustomStart("");
      setCustomEnd("");
      return;
    }
    if (sameYearMonth(next, lastYM)) {
      setPeriod("last_month");
      setSteppedMonth(null);
      setCustomStart("");
      setCustomEnd("");
      return;
    }
    const bounds = monthBounds(next);
    setPeriod("custom");
    setSteppedMonth(next);
    setCustomStart(bounds.start);
    setCustomEnd(bounds.end);
  };

  const handlePeriodSelect = (next: PeriodPreset) => {
    setPeriod(next);
    setSteppedMonth(null);
    if (next !== "custom") {
      setCustomStart("");
      setCustomEnd("");
    }
  };

  const queryParams = {
    period,
    ...(period === "custom" && customStart ? { start_date: customStart } : {}),
    ...(period === "custom" && customEnd ? { end_date: customEnd } : {}),
    overview_granularity: granularity,
  };

  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard(queryParams),
    queryFn: () => api.dashboard(queryParams),
    placeholderData: keepPreviousData,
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
  const monthNames = language === "es" ? MONTHS_ES : MONTHS_EN;
  const steppedMonthLabel = steppedMonth
    ? `${monthNames[steppedMonth.month - 1]} ${steppedMonth.year}`
    : null;

  return (
    <div className="space-y-4">
      {/* Compact Single-Row Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Compact Period Stepper Pill */}
          <div className="inline-flex items-center rounded-full bg-surface p-1">
            {showMonthStepper && (
              <button
                type="button"
                onClick={() => stepMonth(-1)}
                aria-label={t("dash.period.prevMonth")}
                title={t("dash.period.prevMonth")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink active:scale-[0.94]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}

            <div className="relative inline-flex items-center">
              <select
                aria-label="Dashboard period"
                value={period}
                onChange={(e) => handlePeriodSelect(e.target.value as PeriodPreset)}
                className="appearance-none rounded-full bg-transparent py-1 pr-7 pl-3 text-xs font-medium text-ink transition hover:bg-surface-2 focus:outline-none"
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value === "custom" && steppedMonthLabel ? steppedMonthLabel : t(opt.key)}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-muted" />
            </div>

            {showMonthStepper && (
              <button
                type="button"
                onClick={() => stepMonth(1)}
                disabled={isAtCurrentMonth}
                aria-label={t("dash.period.nextMonth")}
                title={t("dash.period.nextMonth")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink active:scale-[0.94] disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {dashboardQuery.isFetching && !dashboardQuery.isLoading && (
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-muted" />
          )}
        </div>

        {/* Right: Quiet Scheduled Due Pill (when > 0) + Tonal USD/COP Rate Pill */}
        {report && (
          <div className="flex flex-wrap items-center gap-2">
            {(report.pending_scheduled_count ?? 0) > 0 && (
              <Link
                to="/transactions?tab=scheduled"
                className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-2 text-xs font-medium text-accent transition hover:opacity-90 active:scale-[0.97]"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                <span className="tabular-nums">
                  {report.pending_scheduled_count} {t("dash.scheduledDue")}
                </span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setFxOpen(true)}
              className="inline-flex items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-xs transition hover:bg-surface-2 active:scale-[0.97]"
            >
              <span className="text-muted">USD/COP</span>
              <span className="font-semibold text-ink tabular-nums">
                {fmt.fxRate(report.fx.rate)}
              </span>
              {report.fx.is_manual_override && (
                <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-medium text-info">
                  Manual
                </span>
              )}
              {report.fx.is_stale && (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
                  Stale
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Custom Date Inputs — smoothly revealed for manual Custom ranges */}
      <Collapsible open={period === "custom" && !steppedMonth}>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="date"
            aria-label="Custom start date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="rounded-full border border-hairline-strong bg-surface px-3 py-1.5 text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
          />
          <span className="text-xs text-subtle">–</span>
          <input
            type="date"
            aria-label="Custom end date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="rounded-full border border-hairline-strong bg-surface px-3 py-1.5 text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
          />
        </div>
      </Collapsible>

      {/* Calm Integrity Alert Banner — only rendered if an integrity check fails */}
      <Collapsible open={Boolean(report && report.health.status !== "OK")}>
        {report && (
          <button
            type="button"
            onClick={() => setHealthOpen(true)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-expense-soft px-4 py-3 text-left text-xs text-expense transition hover:opacity-90 active:scale-[0.99]"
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
      </Collapsible>

      {/* Loading / Error states */}
      {dashboardQuery.isLoading && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="h-64 animate-pulse rounded-3xl bg-surface" />
          ))}
        </div>
      )}

      {dashboardQuery.isError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl bg-expense-soft p-4 text-sm text-expense"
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
        <div
          className={`grid grid-cols-1 gap-4 transition-opacity duration-150 md:grid-cols-2 lg:grid-cols-3 ${
            dashboardQuery.isPlaceholderData ? "opacity-70" : "opacity-100"
          }`}
        >
          {/* Row 1 */}
          <CurrentPositionCard
            staggerIndex={0}
            position={report.current_position}
            cashReality={report.cash_reality}
            onUpdateFloor={async (val) => {
              await floorMutation.mutateAsync(val);
            }}
            isUpdatingFloor={floorMutation.isPending}
            isOffline={isOffline}
          />
          <CategoryTableCard
            staggerIndex={1}
            title={t("dash.spendingByCategory")}
            rows={report.spending_by_category}
            transactionType="Expense"
            headerRight={
              <button
                type="button"
                onClick={() => setCapsOpen(true)}
                className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[10px] font-medium text-muted transition hover:bg-surface-hover hover:text-ink active:scale-[0.96]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>{t("caps.button")}</span>
              </button>
            }
          />
          <CategoryTableCard
            staggerIndex={2}
            title={t("dash.incomeByCategory")}
            rows={report.income_by_category}
            transactionType="Income"
          />

          {/* Row 2 */}
          <NetWorthEvolutionChart staggerIndex={3} points={report.net_worth_evolution} />
          <CategoryBreakdownChart
            staggerIndex={4}
            title={t("dash.spendingBreakdown")}
            rows={report.spending_by_category}
            variant="spending"
          />
          <CategoryBreakdownChart
            staggerIndex={5}
            title={t("dash.incomeBreakdown")}
            rows={report.income_by_category}
            variant="income"
          />

          {/* Row 3 */}
          <MonthlyOverviewCard
            staggerIndex={6}
            rows={report.monthly_overview}
            granularity={granularity}
            onGranularityChange={setGranularity}
          />
          <PeriodCashFlowCard staggerIndex={7} cashFlow={report.period_cash_flow} />
          <ActiveGoalsCard staggerIndex={8} goals={report.active_goals} />
        </div>
      )}

      {/* Modals */}
      <HealthModal open={healthOpen} onClose={() => setHealthOpen(false)} />
      <CategoryCapsModal open={capsOpen} onClose={() => setCapsOpen(false)} isOffline={isOffline} />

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
