import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { prefersReducedMotion } from "../../components/motion";
import { useAppSettings, useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import { toChartCoordinate } from "../../lib/money";
import type { MonthlyOverviewRow, OverviewGranularity } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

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

interface MonthlyOverviewCardProps {
  rows: MonthlyOverviewRow[];
  granularity: OverviewGranularity;
  onGranularityChange: (granularity: OverviewGranularity) => void;
  staggerIndex?: number;
}

interface BarDatum {
  label: string;
  tickLabel: string;
  income: number;
  expenses: number;
  income_cop: string;
  expenses_cop: string;
  period_start: string;
  period_end: string;
}

const GRANULARITY_OPTIONS: { value: OverviewGranularity; label: string }[] = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "yearly", label: "Yearly" },
];

export function MonthlyOverviewCard({
  rows,
  granularity,
  onGranularityChange,
  staggerIndex,
}: MonthlyOverviewCardProps) {
  const fmt = useFormatters();
  const { language } = useAppSettings();
  const t = useT();
  const animate = !prefersReducedMotion();
  const data: BarDatum[] = useMemo(() => {
    const months = language === "es" ? MONTHS_ES : MONTHS_EN;
    const hasMultipleYears = new Set(rows.map((r) => r.year)).size > 1;
    return rows.map((r, idx) => {
      let tickLabel = r.label;
      if (granularity === "monthly") {
        const shortMonth = months[r.month - 1] ?? r.label;
        const showYear = hasMultipleYears && (idx === 0 || r.year !== rows[idx - 1].year);
        tickLabel = showYear ? `${shortMonth} '${String(r.year).slice(-2)}` : shortMonth;
      }
      return {
        label: r.label,
        tickLabel,
        income: toChartCoordinate(r.income_cop),
        expenses: toChartCoordinate(r.expenses_cop),
        income_cop: r.income_cop,
        expenses_cop: r.expenses_cop,
        period_start: r.period_start,
        period_end: r.period_end,
      };
    });
  }, [rows, granularity, language]);

  return (
    <DashboardCard
      title={t("dash.monthlyOverview")}
      staggerIndex={staggerIndex}
      headerRight={
        <select
          aria-label="Overview granularity"
          value={granularity}
          onChange={(e) => onGranularityChange(e.target.value as OverviewGranularity)}
          className="rounded-full bg-surface-2 px-3 py-1 text-[10px] font-medium text-ink transition hover:bg-surface-3 focus:outline-none"
        >
          {GRANULARITY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      }
    >
      {data.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-subtle">
          No cash-flow history yet.
        </div>
      ) : (
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="tickLabel"
                interval={data.length <= 8 ? 0 : "preserveStartEnd"}
                padding={{ left: 12, right: 12 }}
                tick={{ fill: "var(--chart-axis)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => fmt.shortAxisCop(v)}
                tick={{ fill: "var(--chart-axis)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Legend
                verticalAlign="top"
                height={24}
                iconSize={7}
                iconType="circle"
                wrapperStyle={{ fontSize: "11px", color: "var(--muted)" }}
              />
              <Tooltip
                cursor={{ fill: "var(--surface-hover)", opacity: 0.45 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as BarDatum;
                  return (
                    <div className="rounded-2xl border border-hairline-strong bg-surface/90 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-md">
                      <div className="text-[11px] font-medium text-muted">{row.label}</div>
                      <div className="mt-1.5 flex items-center justify-between gap-4 text-positive tabular-nums">
                        <span>Income</span>
                        <span className="font-semibold">{fmt.cop(row.income_cop)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-4 text-expense tabular-nums">
                        <span>Expenses</span>
                        <span className="font-semibold">{fmt.cop(row.expenses_cop)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="income"
                name="Income"
                fill="var(--positive)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={animate}
                animationDuration={420}
                animationEasing="ease-out"
              />
              <Bar
                dataKey="expenses"
                name="Expenses"
                fill="var(--expense)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={animate}
                animationDuration={420}
                animationEasing="ease-out"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardCard>
  );
}
